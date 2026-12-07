/**
 * Student roster CRUD, lifecycle (deactivate/reactivate), resend activation, HQ campus transfer,
 * and scoped detail/activity reads (Prompt 8.3; plan.md §11.11, §6.5, §9.4, §19.2).
 */
import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import {
  ActivationRateLimitError,
  extractEmailDomain,
  FreshAuthRequiredError,
  isAllowedStudentEmailDomain,
  normalizeEmail,
  normalizeRollNo,
  resendStudentActivationForAdmin,
  revokeAllSessionsForUser,
} from "../auth";
import {
  computeProfileCompletionPercent,
  ForbiddenError,
  NotFoundError,
  project,
  type AdminTitle,
  type Scope,
} from "../authz";
import { auditedRead } from "../authz/read-audit";
import { MailDeliveryError, type Mailer } from "../mail";
import { revokeAdminGrant, type RevokeResult } from "./hq-admins";
import { assertHqScope } from "./hq-structure";
import { assertValidScope } from "./index";
import { getHqFieldAudiences } from "./profile-visibility";
import { mapConstraintErrors, RuleViolationError } from "./rules";

import type { AuditActor } from "../audit";

const {
  academicSession,
  activationToken,
  auditLog,
  batch,
  batchSessionYear,
  campus,
  enrolment,
  externalAccount,
  roleAssignment,
  section,
  student,
  studentProfile,
  user,
} = schema;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STUDENT_CONSTRAINTS = {
  student_campus_roll_no_key: {
    message: "A student with this roll number already exists on this campus.",
    field: "rollNo",
    code: "student_duplicate_roll_no",
  },
  student_official_email_key: {
    message: "A student with this email already exists.",
    field: "officialEmail",
    code: "student_duplicate_email",
  },
  user_email_key: {
    message: "Another account already uses this email address.",
    field: "officialEmail",
    code: "user_duplicate_email",
  },
} as const;

function assertAdminOrHqStudentScope(scope: Scope): void {
  assertValidScope(scope);
  if (
    scope.audience !== "campus_admin_staff" &&
    scope.audience !== "campus_admin_student" &&
    scope.audience !== "super_admin"
  ) {
    throw new ForbiddenError(
      "Student management requires Campus Admin or HQ scope.",
      "role_forbidden",
    );
  }
}

function todayIsoDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function assertRollNoMatchesCampusPattern(settings: Record<string, unknown>, rollNo: string): void {
  const raw = settings.rollNoPattern;
  if (typeof raw !== "string" || raw.trim().length === 0) return;
  let re: RegExp;
  try {
    re = new RegExp(raw);
  } catch {
    return;
  }
  if (!re.test(rollNo)) {
    throw new RuleViolationError(
      `Roll number "${rollNo}" does not match this campus's roll pattern.`,
      "rollNo",
      "student_roll_pattern",
    );
  }
}

async function assertAllowedStudentEmail(db: Executor, email: string): Promise<void> {
  const domain = extractEmailDomain(email);
  if (!domain || !(await isAllowedStudentEmailDomain(db, domain))) {
    throw new RuleViolationError(
      `${domain || "That domain"} is not an allowed student email domain.`,
      "officialEmail",
      "student_email_domain",
    );
  }
}

async function loadCampusChecked(
  db: Executor,
  campusId: string,
  options: { readonly requireActive?: boolean; readonly field?: string } = {},
) {
  const [row] = await db.select().from(campus).where(eq(campus.id, campusId)).limit(1);
  if (!row) {
    throw new RuleViolationError("Choose an existing campus.", options.field, "campus_not_found");
  }
  if (options.requireActive && row.status !== "active") {
    throw new RuleViolationError("This campus is not active.", options.field, "campus_not_active");
  }
  return row;
}

async function loadBatchAndSectionChecked(
  db: Executor,
  campusId: string,
  batchId: string,
  sectionId: string | null | undefined,
  fields: { readonly batchField?: string; readonly sectionField?: string } = {},
) {
  const [batchRow] = await db
    .select({ id: batch.id, campusId: batch.campusId, label: batch.label, status: batch.status })
    .from(batch)
    .where(eq(batch.id, batchId))
    .limit(1);
  if (!batchRow || batchRow.campusId !== campusId) {
    throw new RuleViolationError(
      "Choose a batch that belongs to this campus.",
      fields.batchField ?? "batchId",
      "batch_campus_mismatch",
    );
  }
  let sectionRow: { id: string; code: string; batchId: string } | null = null;
  if (sectionId) {
    const [found] = await db
      .select({ id: section.id, code: section.code, batchId: section.batchId })
      .from(section)
      .where(eq(section.id, sectionId))
      .limit(1);
    if (!found || found.batchId !== batchId) {
      throw new RuleViolationError(
        "Choose a section that belongs to the selected batch.",
        fields.sectionField ?? "sectionId",
        "section_batch_mismatch",
      );
    }
    sectionRow = found;
  }
  return { batchRow, sectionRow };
}

async function findActiveCampusAdminGrant(db: Executor, userId: string | null) {
  if (!userId) return null;
  const [row] = await db
    .select({
      id: roleAssignment.id,
      userId: roleAssignment.userId,
      campusId: roleAssignment.campusId,
      title: roleAssignment.title,
    })
    .from(roleAssignment)
    .where(
      and(
        eq(roleAssignment.userId, userId),
        eq(roleAssignment.role, "campus_admin"),
        isNull(roleAssignment.revokedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function hasActiveSuperAdminGrant(db: Executor, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: roleAssignment.id })
    .from(roleAssignment)
    .where(
      and(
        eq(roleAssignment.userId, userId),
        eq(roleAssignment.role, "super_admin"),
        isNull(roleAssignment.revokedAt),
      ),
    )
    .limit(1);
  return Boolean(row);
}

// ── Snapshots & Types ───────────────────────────────────────────────────────────────────────────

export interface StudentMutationSnapshot {
  readonly id: string;
  readonly campusId: string;
  readonly rollNo: string;
  readonly fullName: string;
  readonly officialEmail: string;
  readonly phone: string | null;
  readonly status: "invited" | "active" | "inactive" | "graduated" | "transferred";
  readonly batchId: string | null;
  readonly sectionId: string | null;
  readonly track: string | null;
}

export interface CreateStudentInput {
  readonly campusId?: string | null;
  readonly rollNo: string;
  readonly fullName: string;
  readonly officialEmail: string;
  readonly batchId: string;
  readonly sectionId?: string | null;
  readonly phone?: string | null;
  readonly track?: string | null;
  readonly now?: Date;
}

export async function createStudent(
  scope: Scope,
  tx: Executor,
  input: CreateStudentInput,
): Promise<StudentMutationSnapshot> {
  assertAdminOrHqStudentScope(scope);
  const campusId =
    scope.campusIds === "all" ? input.campusId : (input.campusId ?? scope.campusIds[0]);
  if (!campusId) {
    throw new RuleViolationError("Choose a campus.", "campusId", "campus_required");
  }
  if (scope.campusIds !== "all" && !scope.campusIds.includes(campusId)) {
    throw new ForbiddenError(
      "Requested campus does not match assigned campus grant.",
      "campus_scope_mismatch",
    );
  }

  const campusRow = await loadCampusChecked(tx, campusId, {
    requireActive: true,
    field: "campusId",
  });
  const rollNo = normalizeRollNo(input.rollNo);
  assertRollNoMatchesCampusPattern(campusRow.settings, rollNo);

  const officialEmail = normalizeEmail(input.officialEmail);
  await assertAllowedStudentEmail(tx, officialEmail);
  await loadBatchAndSectionChecked(tx, campusId, input.batchId, input.sectionId ?? null);

  const phone = input.phone?.trim() || null;
  const track = input.track?.trim() || null;
  const fullName = input.fullName.trim();
  const startsOn = todayIsoDate(input.now);

  return mapConstraintErrors(async () => {
    const [created] = await tx
      .insert(student)
      .values({
        campusId,
        rollNo,
        fullName,
        officialEmail,
        phone,
        status: "invited",
      })
      .returning();
    if (!created) throw new Error("student insert returned no row");

    await tx.insert(studentProfile).values({
      studentId: created.id,
      track,
    });

    await tx.insert(enrolment).values({
      studentId: created.id,
      batchId: input.batchId,
      sectionId: input.sectionId ?? null,
      startsOn,
      isActive: true,
      reason: "admission",
    });

    return {
      id: created.id,
      campusId: created.campusId,
      rollNo: created.rollNo,
      fullName: created.fullName,
      officialEmail: created.officialEmail,
      phone: created.phone,
      status: created.status,
      batchId: input.batchId,
      sectionId: input.sectionId ?? null,
      track,
    };
  }, STUDENT_CONSTRAINTS);
}

// ── Update ──────────────────────────────────────────────────────────────────────────────────────

export interface UpdateStudentInput {
  readonly studentId: string;
  readonly rollNo: string;
  readonly fullName: string;
  readonly officialEmail: string;
  readonly batchId: string;
  readonly sectionId?: string | null;
  readonly phone?: string | null;
  readonly track?: string | null;
  readonly now?: Date;
}

async function loadScopedStudentForUpdate(scope: Scope, tx: Executor, studentId: string) {
  assertAdminOrHqStudentScope(scope);
  if (!UUID_RE.test(studentId)) {
    throw new NotFoundError("Student not found.");
  }
  const [row] = await tx
    .select()
    .from(student)
    .where(and(eq(student.id, studentId), campusCondition(student.campusId, scope.campusIds)))
    .for("update")
    .limit(1);
  if (!row) {
    throw new NotFoundError("Student not found.");
  }
  return row;
}

async function loadActiveEnrolmentRow(tx: Executor, studentId: string) {
  const [row] = await tx
    .select()
    .from(enrolment)
    .where(and(eq(enrolment.studentId, studentId), eq(enrolment.isActive, true)))
    .limit(1);
  return row ?? null;
}

export async function updateStudent(
  scope: Scope,
  tx: Executor,
  input: UpdateStudentInput,
): Promise<{
  readonly before: StudentMutationSnapshot;
  readonly after: StudentMutationSnapshot;
}> {
  const existing = await loadScopedStudentForUpdate(scope, tx, input.studentId);
  const campusRow = await loadCampusChecked(tx, existing.campusId);

  const rollNo = normalizeRollNo(input.rollNo);
  assertRollNoMatchesCampusPattern(campusRow.settings, rollNo);

  const officialEmail = normalizeEmail(input.officialEmail);
  if (officialEmail !== existing.officialEmail.toLowerCase()) {
    await assertAllowedStudentEmail(tx, officialEmail);
  }

  await loadBatchAndSectionChecked(tx, existing.campusId, input.batchId, input.sectionId ?? null);

  const activeEnrolment = await loadActiveEnrolmentRow(tx, existing.id);
  const [profileRow] = await tx
    .select({ track: studentProfile.track })
    .from(studentProfile)
    .where(eq(studentProfile.studentId, existing.id))
    .limit(1);

  const canSeePhone = scope.audience === "campus_admin_staff" || scope.audience === "super_admin";
  const nextPhone =
    canSeePhone && input.phone !== undefined ? input.phone?.trim() || null : existing.phone;
  const nextTrack = input.track?.trim() || null;
  const fullName = input.fullName.trim();
  const nextSectionId = input.sectionId ?? null;
  const today = todayIsoDate(input.now);

  const before: StudentMutationSnapshot = {
    id: existing.id,
    campusId: existing.campusId,
    rollNo: existing.rollNo,
    fullName: existing.fullName,
    officialEmail: existing.officialEmail,
    phone: canSeePhone ? existing.phone : null,
    status: existing.status,
    batchId: activeEnrolment?.batchId ?? null,
    sectionId: activeEnrolment?.sectionId ?? null,
    track: profileRow?.track ?? null,
  };

  return mapConstraintErrors(async () => {
    const [updated] = await tx
      .update(student)
      .set({
        rollNo,
        fullName,
        officialEmail,
        phone: nextPhone,
      })
      .where(eq(student.id, existing.id))
      .returning();
    if (!updated) throw new Error("student update returned no row");

    if (existing.userId && officialEmail !== existing.officialEmail.toLowerCase()) {
      await tx
        .update(user)
        .set({ email: officialEmail, name: fullName })
        .where(eq(user.id, existing.userId));
    }

    await tx
      .insert(studentProfile)
      .values({ studentId: existing.id, track: nextTrack })
      .onConflictDoUpdate({
        target: studentProfile.studentId,
        set: { track: nextTrack },
      });

    const batchChanged = activeEnrolment ? activeEnrolment.batchId !== input.batchId : true;
    const sectionChanged = activeEnrolment ? activeEnrolment.sectionId !== nextSectionId : false;
    if (!activeEnrolment || batchChanged || sectionChanged) {
      if (activeEnrolment) {
        await tx
          .update(enrolment)
          .set({ isActive: false, endsOn: today })
          .where(eq(enrolment.id, activeEnrolment.id));
      }
      await tx.insert(enrolment).values({
        studentId: existing.id,
        batchId: input.batchId,
        sectionId: nextSectionId,
        startsOn: today,
        isActive: true,
        reason: !activeEnrolment ? "admission" : batchChanged ? "repeat" : "section_change",
      });
    }

    return {
      before,
      after: {
        id: updated.id,
        campusId: updated.campusId,
        rollNo: updated.rollNo,
        fullName: updated.fullName,
        officialEmail: updated.officialEmail,
        phone: canSeePhone ? updated.phone : null,
        status: updated.status,
        batchId: input.batchId,
        sectionId: nextSectionId,
        track: nextTrack,
      },
    };
  }, STUDENT_CONSTRAINTS);
}

// ── Deactivate / Reactivate ─────────────────────────────────────────────────────────────────────

export interface DeactivateStudentResult {
  readonly studentId: string;
  readonly campusId: string;
  readonly before: { readonly status: string; readonly deactivationReason: string | null };
  readonly after: {
    readonly status: "inactive";
    readonly deactivationReason: string;
    readonly deactivatedAt: Date;
  };
  readonly hasActiveAdminGrant: boolean;
  readonly adminGrantTitle: AdminTitle | null;
  readonly revokedGrant: RevokeResult | null;
  readonly sessionsRevoked: number;
}

export async function deactivateStudent(
  scope: Scope,
  tx: Executor,
  input: {
    readonly studentId: string;
    readonly actorUserId: string;
    readonly reason: string;
    readonly revokeAdminGrant?: boolean;
    readonly hasFreshAuth?: boolean;
    readonly now?: Date;
  },
): Promise<DeactivateStudentResult> {
  const now = input.now ?? new Date();
  const reason = input.reason.trim();
  if (!reason) {
    throw new RuleViolationError("Give a reason for deactivating.", "reason", "reason_required");
  }

  const existing = await loadScopedStudentForUpdate(scope, tx, input.studentId);
  if (existing.userId && existing.userId === input.actorUserId) {
    throw new ForbiddenError("You cannot deactivate your own student record.", "role_forbidden");
  }
  if (existing.status !== "invited" && existing.status !== "active") {
    throw new RuleViolationError(
      `Only active or invited students can be deactivated (current status: ${existing.status}).`,
      undefined,
      "student_not_active",
    );
  }

  const activeGrant = await findActiveCampusAdminGrant(tx, existing.userId);
  let revokedGrant: RevokeResult | null = null;
  let sessionsRevoked = 0;

  if (activeGrant && input.revokeAdminGrant) {
    if (scope.campusIds !== "all") {
      throw new ForbiddenError(
        "Only Mirai HQ can revoke a Campus Admin grant.",
        "super_admin_only",
      );
    }
    if (!input.hasFreshAuth) {
      throw new FreshAuthRequiredError(15);
    }
  }

  await tx
    .update(student)
    .set({ status: "inactive", deactivatedAt: now, deactivationReason: reason })
    .where(eq(student.id, existing.id));

  await tx
    .update(activationToken)
    .set({ usedAt: now })
    .where(
      and(
        eq(activationToken.studentId, existing.id),
        eq(activationToken.purpose, "student_activation"),
        isNull(activationToken.usedAt),
      ),
    );

  if (existing.userId) {
    sessionsRevoked = await revokeAllSessionsForUser(tx, existing.userId);
    const isSuperAdmin = await hasActiveSuperAdminGrant(tx, existing.userId);
    if (!isSuperAdmin) {
      await tx.update(user).set({ status: "disabled" }).where(eq(user.id, existing.userId));
    }
    if (activeGrant && input.revokeAdminGrant) {
      revokedGrant = await revokeAdminGrant(tx, {
        actorUserId: input.actorUserId,
        grantId: activeGrant.id,
        reason: `Student deactivated: ${reason}`,
        now,
      });
    }
  }

  return {
    studentId: existing.id,
    campusId: existing.campusId,
    before: { status: existing.status, deactivationReason: existing.deactivationReason },
    after: { status: "inactive", deactivationReason: reason, deactivatedAt: now },
    hasActiveAdminGrant: Boolean(activeGrant && !revokedGrant),
    adminGrantTitle: activeGrant?.title ?? null,
    revokedGrant,
    sessionsRevoked,
  };
}

export interface ReactivateStudentResult {
  readonly studentId: string;
  readonly campusId: string;
  readonly before: { readonly status: string; readonly deactivationReason: string | null };
  readonly after: { readonly status: "invited" | "active"; readonly deactivationReason: null };
  readonly reason: string;
}

export async function reactivateStudent(
  scope: Scope,
  tx: Executor,
  input: { readonly studentId: string; readonly reason: string },
): Promise<ReactivateStudentResult> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new RuleViolationError("Give a reason for reactivating.", "reason", "reason_required");
  }

  const existing = await loadScopedStudentForUpdate(scope, tx, input.studentId);
  if (existing.status !== "inactive") {
    throw new RuleViolationError(
      "Only deactivated students can be reactivated.",
      undefined,
      "student_not_inactive",
    );
  }

  const restoredStatus: "invited" | "active" = existing.userId ? "active" : "invited";
  await tx
    .update(student)
    .set({ status: restoredStatus, deactivatedAt: null, deactivationReason: null })
    .where(eq(student.id, existing.id));

  if (existing.userId) {
    await tx.update(user).set({ status: "active" }).where(eq(user.id, existing.userId));
  }

  return {
    studentId: existing.id,
    campusId: existing.campusId,
    before: { status: existing.status, deactivationReason: existing.deactivationReason },
    after: { status: restoredStatus, deactivationReason: null },
    reason,
  };
}

// ── Resend activation ───────────────────────────────────────────────────────────────────────────

export async function resendStudentActivation(
  scope: Scope,
  tx: Executor,
  input: {
    readonly studentId: string;
    readonly baseURL?: string;
    readonly mailer?: Mailer;
    readonly requestId?: string | null;
    readonly now?: Date;
  },
): Promise<{ readonly studentId: string; readonly campusId: string; readonly email: string }> {
  const existing = await loadScopedStudentForUpdate(scope, tx, input.studentId);
  if (existing.status !== "invited" || existing.userId !== null) {
    throw new RuleViolationError(
      "Only unactivated students in invited status can receive an activation link.",
      undefined,
      "student_already_activated",
    );
  }

  await assertAllowedStudentEmail(tx, existing.officialEmail);

  try {
    await resendStudentActivationForAdmin(tx, {
      studentId: existing.id,
      campusId: existing.campusId,
      email: existing.officialEmail,
      fullName: existing.fullName,
      ...(input.baseURL ? { baseURL: input.baseURL } : {}),
      ...(input.mailer ? { mailer: input.mailer } : {}),
      ...(input.requestId ? { requestId: input.requestId } : {}),
      ...(input.now ? { now: input.now } : {}),
    });
  } catch (error) {
    if (error instanceof ActivationRateLimitError) {
      throw new RuleViolationError(error.message, undefined, "activation_rate_limited");
    }
    if (error instanceof MailDeliveryError) {
      throw new RuleViolationError(
        "The activation email could not be sent right now. Try again later.",
        undefined,
        "activation_mail_failed",
      );
    }
    throw error;
  }

  return {
    studentId: existing.id,
    campusId: existing.campusId,
    email: existing.officialEmail,
  };
}

// ── HQ Transfer ─────────────────────────────────────────────────────────────────────────────────

export interface TransferStudentInput {
  readonly studentId: string;
  readonly actorUserId: string;
  readonly targetCampusId: string;
  readonly targetBatchId: string;
  readonly targetSectionId?: string | null;
  readonly rollNo?: string | null;
  readonly reason: string;
  readonly confirmRevokeGrant?: boolean;
  readonly hasFreshAuth?: boolean;
  readonly now?: Date;
}

export interface TransferStudentResult {
  readonly studentId: string;
  readonly campusId: string;
  readonly before: {
    readonly campusId: string;
    readonly batchId: string | null;
    readonly sectionId: string | null;
    readonly rollNo: string;
  };
  readonly after: {
    readonly campusId: string;
    readonly batchId: string;
    readonly sectionId: string | null;
    readonly rollNo: string;
  };
  readonly reason: string;
  readonly revokedGrant: RevokeResult | null;
}

export async function transferStudent(
  scope: Scope,
  tx: Executor,
  input: TransferStudentInput,
): Promise<TransferStudentResult> {
  assertHqScope(scope);
  const now = input.now ?? new Date();
  const reason = input.reason.trim();
  if (!reason) {
    throw new RuleViolationError("Give a reason for the transfer.", "reason", "reason_required");
  }

  const existing = await loadScopedStudentForUpdate(scope, tx, input.studentId);
  if (existing.status !== "invited" && existing.status !== "active") {
    throw new RuleViolationError(
      `Only active or invited students can be transferred (current status: ${existing.status}).`,
      undefined,
      "student_not_transferable",
    );
  }
  if (input.targetCampusId === existing.campusId) {
    throw new RuleViolationError(
      "Choose a different target campus. Edit the student to change batch or section on the same campus.",
      "targetCampusId",
      "transfer_same_campus",
    );
  }

  const targetCampus = await loadCampusChecked(tx, input.targetCampusId, {
    requireActive: true,
    field: "targetCampusId",
  });
  await loadBatchAndSectionChecked(
    tx,
    input.targetCampusId,
    input.targetBatchId,
    input.targetSectionId ?? null,
    { batchField: "targetBatchId", sectionField: "targetSectionId" },
  );

  const nextRollNo = input.rollNo?.trim() ? normalizeRollNo(input.rollNo) : existing.rollNo;
  assertRollNoMatchesCampusPattern(targetCampus.settings, nextRollNo);

  const activeEnrolment = await loadActiveEnrolmentRow(tx, existing.id);
  const oldGrant = await findActiveCampusAdminGrant(tx, existing.userId);
  let revokedGrant: RevokeResult | null = null;

  if (oldGrant) {
    if (!input.confirmRevokeGrant) {
      throw new RuleViolationError(
        "This student holds an active Campus Admin grant on their current campus. Confirm revoking it to complete the transfer.",
        "confirmRevokeGrant",
        "transfer_grant_confirmation_required",
      );
    }
    if (!input.hasFreshAuth) {
      throw new FreshAuthRequiredError(15);
    }
    revokedGrant = await revokeAdminGrant(tx, {
      actorUserId: input.actorUserId,
      grantId: oldGrant.id,
      reason: `Campus transfer: ${reason}`,
      now,
    });
  }

  const today = todayIsoDate(now);
  const targetSectionId = input.targetSectionId ?? null;

  await mapConstraintErrors(async () => {
    // End active enrolment BEFORE updating student.campus_id (enforced by student_campus_change_check trigger).
    if (activeEnrolment) {
      await tx
        .update(enrolment)
        .set({ isActive: false, endsOn: today })
        .where(eq(enrolment.id, activeEnrolment.id));
    }

    await tx
      .update(student)
      .set({ campusId: input.targetCampusId, rollNo: nextRollNo })
      .where(eq(student.id, existing.id));

    await tx.insert(enrolment).values({
      studentId: existing.id,
      batchId: input.targetBatchId,
      sectionId: targetSectionId,
      startsOn: today,
      isActive: true,
      reason: "transfer",
    });
  }, STUDENT_CONSTRAINTS);

  return {
    studentId: existing.id,
    campusId: input.targetCampusId,
    before: {
      campusId: existing.campusId,
      batchId: activeEnrolment?.batchId ?? null,
      sectionId: activeEnrolment?.sectionId ?? null,
      rollNo: existing.rollNo,
    },
    after: {
      campusId: input.targetCampusId,
      batchId: input.targetBatchId,
      sectionId: targetSectionId,
      rollNo: nextRollNo,
    },
    reason,
    revokedGrant,
  };
}

// ── Detail & Activity Reads ─────────────────────────────────────────────────────────────────────

export interface StudentEnrolmentHistoryItem {
  readonly id: string;
  readonly campusId: string;
  readonly campusLabel: string;
  readonly batchId: string;
  readonly batchLabel: string;
  readonly sectionId: string | null;
  readonly sectionCode: string | null;
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly isActive: boolean;
  readonly reason: "admission" | "section_change" | "transfer" | "repeat";
}

export interface StudentDetailView {
  readonly student: {
    readonly id: string;
    readonly campusId: string;
    readonly rollNo: string;
    readonly fullName: string;
    readonly officialEmail: string;
    readonly phone?: string | null;
    readonly status: "invited" | "active" | "inactive" | "graduated" | "transferred";
    readonly activatedAt?: Date | null;
    readonly userId?: string | null;
    readonly deactivatedAt?: Date | null;
    readonly deactivationReason?: string | null;
    readonly createdAt?: Date;
    readonly updatedAt?: Date;
  };
  readonly campusLabel: string;
  readonly campusSlug: string;
  readonly batchId: string | null;
  readonly batchLabel: string | null;
  readonly yearOfStudy: number | null;
  readonly sectionId: string | null;
  readonly sectionCode: string | null;
  readonly profile: {
    readonly bio?: string | null;
    readonly skills?: readonly string[];
    readonly interests?: readonly string[];
    readonly track?: string | null;
    readonly githubUrl?: string | null;
    readonly linkedinUrl?: string | null;
    readonly resumeUrl?: string | null;
    readonly portfolioUrl?: string | null;
  };
  readonly leetcodeHandle: string | null;
  readonly profileCompletion: number;
  readonly enrolments: readonly StudentEnrolmentHistoryItem[];
  readonly activeAdminGrant: {
    readonly grantId: string;
    readonly campusId: string;
    readonly title: AdminTitle;
  } | null;
}

export async function getStudentDetail(
  scope: Scope,
  studentId: string,
  db: Executor = getDb(),
): Promise<StudentDetailView> {
  return auditedRead(scope, studentId, db, async () => {
    assertAdminOrHqStudentScope(scope);
    if (!UUID_RE.test(studentId)) {
      throw new NotFoundError("Student not found.");
    }

    const [row] = await db
      .select({
        student,
        campusName: campus.name,
        campusDisplayLabel: campus.displayLabel,
        campusSlug: campus.slug,
      })
      .from(student)
      .innerJoin(campus, eq(campus.id, student.campusId))
      .where(and(eq(student.id, studentId), campusCondition(student.campusId, scope.campusIds)))
      .limit(1);

    if (!row) {
      throw new NotFoundError("Student not found.");
    }

    const [profileRow] = await db
      .select()
      .from(studentProfile)
      .where(eq(studentProfile.studentId, studentId))
      .limit(1);

    const [leetcodeRow] = await db
      .select({
        handle: externalAccount.handle,
        handleNormalized: externalAccount.handleNormalized,
      })
      .from(externalAccount)
      .where(
        and(
          eq(externalAccount.studentId, studentId),
          eq(externalAccount.platform, "leetcode"),
          eq(externalAccount.active, true),
        ),
      )
      .limit(1);

    const enrolmentRows = await db
      .select({
        id: enrolment.id,
        campusId: batch.campusId,
        campusName: campus.name,
        campusDisplayLabel: campus.displayLabel,
        batchId: enrolment.batchId,
        batchLabel: batch.label,
        sectionId: enrolment.sectionId,
        sectionCode: section.code,
        startsOn: enrolment.startsOn,
        endsOn: enrolment.endsOn,
        isActive: enrolment.isActive,
        reason: enrolment.reason,
      })
      .from(enrolment)
      .innerJoin(batch, eq(batch.id, enrolment.batchId))
      .innerJoin(campus, eq(campus.id, batch.campusId))
      .leftJoin(section, eq(section.id, enrolment.sectionId))
      .where(eq(enrolment.studentId, studentId))
      .orderBy(desc(enrolment.isActive), desc(enrolment.startsOn), desc(enrolment.createdAt));

    const activeEnrolment = enrolmentRows.find((e) => e.isActive) ?? null;
    let yearOfStudy: number | null = null;
    if (activeEnrolment) {
      const [yearRow] = await db
        .select({ yearOfStudy: batchSessionYear.yearOfStudy })
        .from(batchSessionYear)
        .innerJoin(academicSession, eq(academicSession.id, batchSessionYear.sessionId))
        .where(
          and(
            eq(batchSessionYear.batchId, activeEnrolment.batchId),
            eq(academicSession.isCurrent, true),
          ),
        )
        .limit(1);
      yearOfStudy = yearRow?.yearOfStudy ?? null;
    }

    const [activeGrant, hqAudiences] = await Promise.all([
      findActiveCampusAdminGrant(db, row.student.userId),
      getHqFieldAudiences(db),
    ]);
    const projectedStudent = project(
      row.student as unknown as Record<string, unknown>,
      "student",
      scope.audience,
      { hqAudiences },
    );
    const projectedProfile = profileRow
      ? project(
          profileRow as unknown as Record<string, unknown>,
          "student_profile",
          scope.audience,
          {
            hqAudiences,
          },
        )
      : {};

    const profileCompletion = computeProfileCompletionPercent({
      fullName: row.student.fullName,
      officialEmail: row.student.officialEmail,
      campusId: row.student.campusId,
      rollNo: row.student.rollNo,
      batchId: activeEnrolment?.batchId ?? null,
      githubUrl: profileRow?.githubUrl,
      linkedinUrl: profileRow?.linkedinUrl,
      resumeUrl: profileRow?.resumeUrl,
      leetcodeHandle: leetcodeRow?.handleNormalized ?? null,
    });

    return {
      student: projectedStudent as StudentDetailView["student"],
      campusLabel: row.campusDisplayLabel ?? row.campusName,
      campusSlug: row.campusSlug,
      batchId: activeEnrolment?.batchId ?? null,
      batchLabel: activeEnrolment?.batchLabel ?? null,
      yearOfStudy,
      sectionId: activeEnrolment?.sectionId ?? null,
      sectionCode: activeEnrolment?.sectionCode ?? null,
      profile: projectedProfile,
      leetcodeHandle: leetcodeRow?.handle ?? null,
      profileCompletion,
      enrolments: enrolmentRows.map((e) => ({
        id: e.id,
        campusId: e.campusId,
        campusLabel: e.campusDisplayLabel ?? e.campusName,
        batchId: e.batchId,
        batchLabel: e.batchLabel,
        sectionId: e.sectionId,
        sectionCode: e.sectionCode,
        startsOn: e.startsOn,
        endsOn: e.endsOn,
        isActive: e.isActive,
        reason: e.reason,
      })),
      activeAdminGrant: activeGrant
        ? { grantId: activeGrant.id, campusId: activeGrant.campusId!, title: activeGrant.title! }
        : null,
    };
  });
}

export interface StudentActivityItem {
  readonly id: string;
  readonly at: Date;
  readonly action: string;
  readonly actorName: string | null;
  readonly actorRoles: readonly string[];
  readonly campusId: string | null;
  readonly before: unknown;
  readonly after: unknown;
  readonly meta: unknown;
}

function sanitizeAuditSnapshot(value: unknown, audience: Scope["audience"]): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const copy = { ...(value as Record<string, unknown>) };
  if (audience === "campus_admin_student") {
    delete copy.phone;
    delete copy.deactivationReason;
    delete copy.deactivatedAt;
    delete copy.userId;
  } else if (audience === "campus_admin_staff") {
    delete copy.userId;
  }
  return copy;
}

/**
 * Read a student's audit feed through `Scope` (Prompt 8.3). Throws `NotFoundError` (404) if the
 * student is outside `scope`. Campus admins never see pre-transfer audit rows from another campus.
 */
export async function listStudentActivity(
  scope: Scope,
  studentId: string,
  db: Executor = getDb(),
): Promise<StudentActivityItem[]> {
  assertAdminOrHqStudentScope(scope);
  if (!UUID_RE.test(studentId)) {
    throw new NotFoundError("Student not found.");
  }
  const [exists] = await db
    .select({ id: student.id })
    .from(student)
    .where(and(eq(student.id, studentId), campusCondition(student.campusId, scope.campusIds)))
    .limit(1);
  if (!exists) {
    throw new NotFoundError("Student not found.");
  }

  const rows = await db
    .select({
      id: auditLog.id,
      at: auditLog.at,
      action: auditLog.action,
      actorName: user.name,
      actorRoles: auditLog.actorRoles,
      campusId: auditLog.campusId,
      before: auditLog.before,
      after: auditLog.after,
      meta: auditLog.meta,
    })
    .from(auditLog)
    .leftJoin(user, eq(user.id, auditLog.actorUserId))
    .where(
      and(
        eq(auditLog.entityType, "student"),
        eq(auditLog.entityId, studentId),
        campusCondition(auditLog.campusId, scope.campusIds),
      ),
    )
    .orderBy(desc(auditLog.at), desc(auditLog.id))
    .limit(100);

  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    action: r.action,
    actorName: r.actorName ?? null,
    actorRoles: r.actorRoles,
    campusId: r.campusId,
    before: sanitizeAuditSnapshot(r.before, scope.audience),
    after: sanitizeAuditSnapshot(r.after, scope.audience),
    meta: r.meta,
  }));
}

export interface TransferTargetCampusOption {
  readonly id: string;
  readonly label: string;
  readonly batches: readonly {
    readonly id: string;
    readonly label: string;
    readonly sections: readonly { readonly id: string; readonly code: string }[];
  }[];
}

/** Active target campuses with their active batches and sections for HQ student transfer. */
export async function listTransferTargets(
  scope: Scope,
  currentCampusId: string,
  db: Executor = getDb(),
): Promise<TransferTargetCampusOption[]> {
  assertHqScope(scope);
  const campuses = await db
    .select({ id: campus.id, name: campus.name, displayLabel: campus.displayLabel })
    .from(campus)
    .where(and(eq(campus.status, "active"), ne(campus.id, currentCampusId)))
    .orderBy(asc(campus.name));

  if (campuses.length === 0) return [];
  const batches = await db
    .select({
      id: batch.id,
      campusId: batch.campusId,
      label: batch.label,
      startYear: batch.startYear,
    })
    .from(batch)
    .where(eq(batch.status, "active"))
    .orderBy(desc(batch.startYear), asc(batch.label));
  const sections = await db
    .select({ id: section.id, batchId: section.batchId, code: section.code })
    .from(section)
    .orderBy(asc(section.code));

  return campuses.map((c) => ({
    id: c.id,
    label: c.displayLabel ?? c.name,
    batches: batches
      .filter((b) => b.campusId === c.id)
      .map((b) => ({
        id: b.id,
        label: b.label,
        sections: sections
          .filter((s) => s.batchId === b.id)
          .map((s) => ({ id: s.id, code: s.code })),
      })),
  }));
}

export async function listCampusBatchesWithSections(
  scope: Scope,
  campusId?: string | null,
  db: Executor = getDb(),
) {
  assertAdminOrHqStudentScope(scope);
  if (campusId && scope.campusIds !== "all" && !scope.campusIds.includes(campusId)) {
    throw new ForbiddenError(
      "Requested campus does not match assigned campus grant.",
      "campus_scope_mismatch",
    );
  }
  const batchRows = await db
    .select({
      id: batch.id,
      campusId: batch.campusId,
      label: batch.label,
      startYear: batch.startYear,
      status: batch.status,
    })
    .from(batch)
    .where(
      and(
        campusCondition(batch.campusId, scope.campusIds),
        campusId ? eq(batch.campusId, campusId) : undefined,
        eq(batch.status, "active"),
      ),
    )
    .orderBy(desc(batch.startYear), asc(batch.label));

  const sectionRows = await db
    .select({
      id: section.id,
      batchId: section.batchId,
      code: section.code,
    })
    .from(section)
    .innerJoin(batch, eq(batch.id, section.batchId))
    .where(
      and(
        campusCondition(batch.campusId, scope.campusIds),
        campusId ? eq(batch.campusId, campusId) : undefined,
      ),
    )
    .orderBy(asc(section.code));

  return batchRows.map((b) => ({
    id: b.id,
    campusId: b.campusId,
    label: b.label,
    sections: sectionRows
      .filter((s) => s.batchId === b.id)
      .map((s) => ({ id: s.id, code: s.code })),
  }));
}

export type { AuditActor };
