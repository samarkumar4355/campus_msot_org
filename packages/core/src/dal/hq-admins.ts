// HQ admin management (Prompt 7.3; plan.md §4.2, §11.12 "Admin management", §10.1 item 5, §6.6).
// Super Admin only (HQ scope). Mutations take the caller's transaction and an `actorUserId`; they
// re-check self-protection (AC-ROLE-08) even though the web policy already does (defence in depth).
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { getDb, schema, type Executor } from "@campus-msot/db";

import {
  isAllowedStaffEmailDomain,
  issueStaffInviteToken,
  revokeAllSessionsForUser,
  revokeStaffInviteTokens,
  STAFF_INVITE_POLICY,
} from "../auth";
import { ForbiddenError, NotFoundError, type AdminTitle, type Scope } from "../authz";
import {
  getMailer,
  MailDeliveryError,
  sendStaffGrantNoticeEmail,
  sendStaffInviteEmail,
  type Mailer,
} from "../mail";
import { assertHqScope } from "./hq-structure";
import { mapConstraintErrors, RuleViolationError } from "./rules";

const { activationToken, campus, roleAssignment, student, user } = schema;

export const STUDENT_ADMIN_TITLES = ["president", "vice_president", "other"] as const;
export const STAFF_ADMIN_TITLES = ["campus_manager", "faculty_coordinator", "other"] as const;
export type StudentAdminTitle = (typeof STUDENT_ADMIN_TITLES)[number];
export type StaffAdminTitle = (typeof STAFF_ADMIN_TITLES)[number];

export const ADMIN_TITLE_LABELS: Readonly<Record<AdminTitle, string>> = {
  campus_manager: "Campus Manager",
  faculty_coordinator: "Faculty Coordinator",
  president: "President",
  vice_president: "Vice President",
  other: "Other",
};

const GRANT_CONSTRAINTS = {
  role_assignment_one_active_campus_admin_idx: {
    message: "This person already holds an active campus-admin grant. Revoke it first.",
    code: "grant_exists",
  },
  role_assignment_active_user_role_idx: {
    message: "This person already holds an active campus-admin grant. Revoke it first.",
    code: "grant_exists",
  },
} as const;

function assertNotSelf(actorUserId: string, targetUserId: string) {
  if (actorUserId === targetUserId) {
    throw new ForbiddenError("You cannot change your own grants.", "self_grant_mutation_forbidden");
  }
}

// ── Reads ───────────────────────────────────────────────────────────────────────────────────────

export type AdminGrantState = "active" | "invite_pending" | "invite_expired" | "revoked";
export type AdminGrantKind = "student" | "staff";

export interface AdminGrantRow {
  readonly grantId: string;
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly campusId: string;
  readonly campusLabel: string;
  readonly title: AdminTitle;
  readonly kind: AdminGrantKind;
  readonly state: AdminGrantState;
  readonly grantedAt: Date;
  readonly grantedByName: string | null;
  readonly revokedAt: Date | null;
  readonly revokedByName: string | null;
  readonly reason: string | null;
}

/**
 * Campus-admin grants, active ones (default) or the revoked history. `campusId` narrows the list
 * (HQ campus selector, DS-5).
 */
export async function listAdminGrants(
  scope: Scope,
  params: { campusId?: string | null; history?: boolean } = {},
  db: Executor = getDb(),
  now: Date = new Date(),
): Promise<AdminGrantRow[]> {
  assertHqScope(scope);
  const grantor = sql<
    string | null
  >`(select u2.name from ${user} u2 where u2.id = ${roleAssignment}.granted_by)`;
  const revoker = sql<
    string | null
  >`(select u3.name from ${user} u3 where u3.id = ${roleAssignment}.revoked_by)`;
  const pendingInvite = sql<boolean>`exists (select 1 from ${activationToken} t where t.user_id = ${roleAssignment}.user_id and t.purpose = 'staff_invite' and t.used_at is null and t.expires_at > ${now.toISOString()})`;
  const isCampusStudent = sql<boolean>`exists (select 1 from ${student} s where s.user_id = ${roleAssignment}.user_id and s.campus_id = ${roleAssignment}.campus_id and s.status = 'active')`;

  const conditions = [
    eq(roleAssignment.role, "campus_admin"),
    params.history ? isNotNull(roleAssignment.revokedAt) : isNull(roleAssignment.revokedAt),
  ];
  if (params.campusId) conditions.push(eq(roleAssignment.campusId, params.campusId));

  const rows = await db
    .select({
      grantId: roleAssignment.id,
      userId: roleAssignment.userId,
      name: user.name,
      email: user.email,
      userStatus: user.status,
      campusId: roleAssignment.campusId,
      campusName: campus.name,
      campusDisplayLabel: campus.displayLabel,
      title: roleAssignment.title,
      grantedAt: roleAssignment.grantedAt,
      grantedByName: grantor,
      revokedAt: roleAssignment.revokedAt,
      revokedByName: revoker,
      reason: roleAssignment.reason,
      pendingInvite,
      isCampusStudent,
    })
    .from(roleAssignment)
    .innerJoin(user, eq(user.id, roleAssignment.userId))
    .innerJoin(campus, eq(campus.id, roleAssignment.campusId))
    .where(and(...conditions))
    .orderBy(
      asc(campus.name),
      params.history ? desc(roleAssignment.revokedAt) : asc(roleAssignment.title),
      asc(user.name),
    )
    .limit(500);

  return rows.map((r) => {
    let state: AdminGrantState = "active";
    if (r.revokedAt) state = "revoked";
    else if (r.userStatus === "disabled")
      state = r.pendingInvite ? "invite_pending" : "invite_expired";
    return {
      grantId: r.grantId,
      userId: r.userId,
      name: r.name,
      email: r.email,
      campusId: r.campusId!,
      campusLabel: r.campusDisplayLabel ?? r.campusName,
      title: r.title!,
      kind: r.isCampusStudent ? "student" : "staff",
      state,
      grantedAt: r.grantedAt,
      grantedByName: r.grantedByName,
      revokedAt: r.revokedAt,
      revokedByName: r.revokedByName,
      reason: r.reason,
    };
  });
}

export interface AssignableStudentRow {
  readonly studentId: string;
  readonly fullName: string;
  readonly rollNo: string;
  readonly officialEmail: string;
  /** Activated account (a grant needs one). */
  readonly hasAccount: boolean;
  /** Campus label of an active campus-admin grant the student already holds, if any. */
  readonly existingGrantCampus: string | null;
}

/** Active students of `campusId` matching `q` (name, roll number or email), for the assign form. */
export async function searchAssignableStudents(
  scope: Scope,
  params: { campusId: string; q: string },
  db: Executor = getDb(),
): Promise<AssignableStudentRow[]> {
  assertHqScope(scope);
  return queryAssignableStudents(db, params);
}

/**
 * Unscoped candidate search. Callers check scope first: HQ via `searchAssignableStudents`, a
 * campus manager (own campus only) via `searchHandoverCandidates` in `community/team`.
 */
export async function queryAssignableStudents(
  db: Executor,
  params: { campusId: string; q: string },
): Promise<AssignableStudentRow[]> {
  const q = params.q.trim();
  if (q.length < 2) return [];
  const pattern = `%${q.replaceAll(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const existing = sql<
    string | null
  >`(select coalesce(c2.display_label, c2.name) from ${roleAssignment} ra join ${campus} c2 on c2.id = ra.campus_id where ra.user_id = ${student}.user_id and ra.role = 'campus_admin' and ra.revoked_at is null limit 1)`;
  const rows = await db
    .select({
      studentId: student.id,
      fullName: student.fullName,
      rollNo: student.rollNo,
      officialEmail: student.officialEmail,
      userId: student.userId,
      existingGrantCampus: existing,
    })
    .from(student)
    .where(
      and(
        eq(student.campusId, params.campusId),
        eq(student.status, "active"),
        or(
          ilike(student.fullName, pattern),
          ilike(sql`${student.rollNo}::text`, pattern),
          ilike(sql`${student.officialEmail}::text`, pattern),
        ),
      ),
    )
    .orderBy(asc(student.fullName))
    .limit(20);
  return rows.map((r) => ({
    studentId: r.studentId,
    fullName: r.fullName,
    rollNo: r.rollNo,
    officialEmail: r.officialEmail,
    hasAccount: r.userId !== null,
    existingGrantCampus: r.existingGrantCampus,
  }));
}

/** Target user of a grant (for the policy's self-protection check), or null. */
export async function getGrantTargetUserId(db: Executor, grantId: string): Promise<string | null> {
  const [row] = await db
    .select({ userId: roleAssignment.userId })
    .from(roleAssignment)
    .where(eq(roleAssignment.id, grantId))
    .limit(1);
  return row?.userId ?? null;
}

/** Linked user of a student (for the policy's self-protection check), or null. */
export async function getStudentUserId(db: Executor, studentId: string): Promise<string | null> {
  const [row] = await db
    .select({ userId: student.userId })
    .from(student)
    .where(eq(student.id, studentId))
    .limit(1);
  return row?.userId ?? null;
}

/** Existing user with this email (for the policy's self-protection check), or null. */
export async function findUserIdByEmail(db: Executor, email: string): Promise<string | null> {
  const [row] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email.trim().toLowerCase()))
    .limit(1);
  return row?.id ?? null;
}

// ── Mutations ───────────────────────────────────────────────────────────────────────────────────

export interface GrantSnapshot {
  readonly grantId: string;
  readonly userId: string;
  readonly campusId: string;
  readonly title: AdminTitle;
}

async function loadAssignableCampus(db: Executor, campusId: string) {
  const [row] = await db
    .select({
      id: campus.id,
      name: campus.name,
      displayLabel: campus.displayLabel,
      status: campus.status,
    })
    .from(campus)
    .where(eq(campus.id, campusId))
    .limit(1);
  if (!row)
    throw new RuleViolationError("Choose a campus from the list.", "campusId", "grant_campus");
  if (row.status === "archived") {
    throw new RuleViolationError(
      "Archived campuses cannot get new admins.",
      "campusId",
      "grant_campus_archived",
    );
  }
  return { ...row, label: row.displayLabel ?? row.name };
}

/** Refuse when the user already holds an active campus-admin grant (one per user, AC-ROLE-08). */
async function assertNoActiveCampusGrant(db: Executor, userId: string, targetCampusId: string) {
  const [existing] = await db
    .select({
      campusId: roleAssignment.campusId,
      title: roleAssignment.title,
      campusName: campus.name,
    })
    .from(roleAssignment)
    .innerJoin(campus, eq(campus.id, roleAssignment.campusId))
    .where(
      and(
        eq(roleAssignment.userId, userId),
        eq(roleAssignment.role, "campus_admin"),
        isNull(roleAssignment.revokedAt),
      ),
    )
    .limit(1);
  if (!existing) return;
  if (existing.campusId === targetCampusId) {
    throw new RuleViolationError(
      `This person is already an admin of this campus (${ADMIN_TITLE_LABELS[existing.title!]}). Change their title instead.`,
      undefined,
      "grant_exists_same_campus",
    );
  }
  throw new RuleViolationError(
    `This person already holds an active admin grant at ${existing.campusName}. Revoke that grant first.`,
    undefined,
    "grant_exists_other_campus",
  );
}

async function insertGrant(
  db: Executor,
  values: {
    userId: string;
    campusId: string;
    title: AdminTitle;
    grantedBy: string;
    reason: string | null;
  },
): Promise<GrantSnapshot> {
  const [row] = await mapConstraintErrors(
    () =>
      db
        .insert(roleAssignment)
        .values({ ...values, role: "campus_admin" })
        .returning(),
    GRANT_CONSTRAINTS,
  );
  if (!row) throw new Error("grant insert returned no row");
  return { grantId: row.id, userId: row.userId, campusId: row.campusId!, title: row.title! };
}

/**
 * (a) Make an active student of `campusId` a campus admin (President, VP or Other). The student must
 * belong to that campus (a student of another campus is rejected) and have an activated account.
 */
export async function assignStudentAdmin(
  db: Executor,
  input: {
    actorUserId: string;
    campusId: string;
    studentId: string;
    title: StudentAdminTitle;
    note: string | null;
  },
): Promise<GrantSnapshot & { studentId: string; studentName: string }> {
  await loadAssignableCampus(db, input.campusId);
  const [row] = await db
    .select({
      id: student.id,
      campusId: student.campusId,
      status: student.status,
      userId: student.userId,
      fullName: student.fullName,
      userStatus: user.status,
    })
    .from(student)
    .leftJoin(user, eq(user.id, student.userId))
    .where(eq(student.id, input.studentId))
    .limit(1);
  if (!row) throw new NotFoundError("Student not found.");
  if (row.campusId !== input.campusId) {
    throw new RuleViolationError(
      "This student belongs to another campus. Only a student of the same campus can be its President or VP.",
      undefined,
      "grant_student_other_campus",
    );
  }
  if (row.status !== "active") {
    throw new RuleViolationError(
      "Only active students can be assigned.",
      undefined,
      "grant_student_inactive",
    );
  }
  if (!row.userId || row.userStatus !== "active") {
    throw new RuleViolationError(
      "This student has not activated their account yet, so they cannot hold a grant.",
      undefined,
      "grant_student_no_account",
    );
  }
  assertNotSelf(input.actorUserId, row.userId);
  await assertNoActiveCampusGrant(db, row.userId, input.campusId);
  const grant = await insertGrant(db, {
    userId: row.userId,
    campusId: input.campusId,
    title: input.title,
    grantedBy: input.actorUserId,
    reason: input.note,
  });
  return { ...grant, studentId: row.id, studentName: row.fullName };
}

export interface InviteStaffInput {
  readonly actorUserId: string;
  readonly campusId: string;
  readonly email: string;
  readonly name: string;
  readonly title: StaffAdminTitle;
  /** HQ explicitly allows an email outside the staff domains (audited with the reason). */
  readonly domainException: boolean;
  readonly exceptionReason: string | null;
  readonly mfaRequired: boolean;
  readonly baseURL?: string;
  readonly mailer?: Mailer;
  readonly requestId?: string | null;
  readonly now?: Date;
}

export interface InviteStaffResult extends GrantSnapshot {
  readonly email: string;
  /** `invited`: a new or disabled account got a single-use link; `granted`: an active account. */
  readonly mode: "invited" | "granted";
  readonly createdUser: boolean;
  readonly domainAllowed: boolean;
  readonly domainException: boolean;
}

/**
 * (b) Invite staff as a campus admin. The email must be on an active staff domain, or HQ records an
 * explicit exception with a reason. A new address gets a disabled account, the grant and a 7-day
 * single-use link; a disabled existing account is re-invited; an active account is granted directly
 * and notified.
 */
export async function inviteStaffAdmin(
  db: Executor,
  input: InviteStaffInput,
): Promise<InviteStaffResult> {
  const now = input.now ?? new Date();
  const email = input.email.trim().toLowerCase();
  const domain = email.slice(email.lastIndexOf("@") + 1);
  const target = await loadAssignableCampus(db, input.campusId);

  const domainAllowed = await isAllowedStaffEmailDomain(db, domain);
  if (!domainAllowed && !input.domainException) {
    throw new RuleViolationError(
      `${domain} is not an allowed staff domain. Add it in Settings, or record an exception with a reason.`,
      "email",
      "grant_staff_domain",
    );
  }
  if (!domainAllowed && (!input.exceptionReason || input.exceptionReason.trim().length < 10)) {
    throw new RuleViolationError(
      "Explain the exception in at least 10 characters.",
      "exceptionReason",
      "grant_exception_reason",
    );
  }

  const [existing] = await db
    .select({ id: user.id, status: user.status, name: user.name })
    .from(user)
    .where(eq(user.email, email))
    .limit(1);

  let userId: string;
  let createdUser = false;
  let mode: "invited" | "granted";
  if (existing) {
    assertNotSelf(input.actorUserId, existing.id);
    const [activeStudent] = await db
      .select({ id: student.id })
      .from(student)
      .where(and(eq(student.userId, existing.id), inArray(student.status, ["active", "invited"])))
      .limit(1);
    if (activeStudent) {
      throw new RuleViolationError(
        "This address belongs to an active student. Assign students from the student search (President or VP).",
        "email",
        "grant_staff_is_student",
      );
    }
    await assertNoActiveCampusGrant(db, existing.id, input.campusId);
    userId = existing.id;
    mode = existing.status === "active" ? "granted" : "invited";
  } else {
    const [created] = await db
      .insert(user)
      .values({
        email,
        name: input.name,
        emailVerified: false,
        status: "disabled",
        twoFactorEnabled: false,
      })
      .returning({ id: user.id });
    if (!created) throw new Error("user insert returned no row");
    userId = created.id;
    createdUser = true;
    mode = "invited";
  }

  const grant = await insertGrant(db, {
    userId,
    campusId: input.campusId,
    title: input.title,
    grantedBy: input.actorUserId,
    reason: input.domainException && !domainAllowed ? input.exceptionReason : null,
  });

  const baseURL = (
    input.baseURL ??
    loadServerEnv().APP_BASE_URL ??
    "http://localhost:3000"
  ).replace(/\/+$/, "");
  const mailer = input.mailer ?? getMailer();
  try {
    if (mode === "invited") {
      const { rawToken } = await issueStaffInviteToken(db, userId, now);
      await sendStaffInviteEmail(mailer, {
        to: email,
        recipientName: input.name,
        campusLabel: target.label,
        titleLabel: ADMIN_TITLE_LABELS[input.title],
        acceptUrl: `${baseURL}/staff/accept?token=${encodeURIComponent(rawToken)}`,
        expiresInDays: STAFF_INVITE_POLICY.expiresInDays,
        mfaRequired: input.mfaRequired,
        ...(input.requestId ? { requestId: input.requestId } : {}),
      });
    } else {
      await sendStaffGrantNoticeEmail(mailer, {
        to: email,
        recipientName: existing?.name ?? input.name,
        campusLabel: target.label,
        titleLabel: ADMIN_TITLE_LABELS[input.title],
        loginUrl: `${baseURL}/login`,
        ...(input.requestId ? { requestId: input.requestId } : {}),
      });
    }
  } catch (error) {
    if (error instanceof MailDeliveryError) {
      // Thrown inside the action's transaction: the user, grant and token are rolled back.
      throw new RuleViolationError(
        "The invitation email could not be sent, so nothing was saved. Try again later.",
        undefined,
        "grant_mail_failed",
      );
    }
    throw error;
  }

  return {
    ...grant,
    email,
    mode,
    createdUser,
    domainAllowed,
    domainException: !domainAllowed,
  };
}

async function loadActiveGrantForUpdate(db: Executor, grantId: string) {
  const [row] = await db
    .select()
    .from(roleAssignment)
    .where(and(eq(roleAssignment.id, grantId), eq(roleAssignment.role, "campus_admin")))
    .for("update")
    .limit(1);
  if (!row || row.revokedAt) throw new NotFoundError("Active campus-admin grant not found.");
  return row;
}

async function isActiveStudentOfCampus(
  db: Executor,
  userId: string,
  campusId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: student.id })
    .from(student)
    .where(
      and(eq(student.userId, userId), eq(student.campusId, campusId), eq(student.status, "active")),
    )
    .limit(1);
  return Boolean(row);
}

export interface RevokeResult {
  readonly before: GrantSnapshot & { revokedAt: null };
  readonly after: GrantSnapshot & { revokedAt: Date };
  /** The account had no other grant and no active student record, so it was disabled. */
  readonly userDisabled: boolean;
  readonly sessionsRevoked: number;
  readonly invitesRevoked: number;
}

/**
 * Revoke a campus-admin grant (reason required). A student keeps their account and profile
 * (AC-ROLE-04): /admin access ends on their next request because grants are re-read per request.
 * A staff account left with no active grant is disabled and its sessions revoked.
 */
export async function revokeAdminGrant(
  db: Executor,
  input: { actorUserId: string; grantId: string; reason: string; now?: Date },
): Promise<RevokeResult> {
  const now = input.now ?? new Date();
  const grant = await loadActiveGrantForUpdate(db, input.grantId);
  assertNotSelf(input.actorUserId, grant.userId);

  await db
    .update(roleAssignment)
    .set({ revokedAt: now, revokedBy: input.actorUserId, reason: input.reason })
    .where(eq(roleAssignment.id, grant.id));
  const invitesRevoked = await revokeStaffInviteTokens(db, grant.userId, now);

  const [otherGrant] = await db
    .select({ id: roleAssignment.id })
    .from(roleAssignment)
    .where(and(eq(roleAssignment.userId, grant.userId), isNull(roleAssignment.revokedAt)))
    .limit(1);
  const [studentRecord] = await db
    .select({ id: student.id })
    .from(student)
    .where(and(eq(student.userId, grant.userId), inArray(student.status, ["active", "invited"])))
    .limit(1);

  let userDisabled = false;
  let sessionsRevoked = 0;
  if (!otherGrant && !studentRecord) {
    const disabled = await db
      .update(user)
      .set({ status: "disabled" })
      .where(and(eq(user.id, grant.userId), ne(user.status, "disabled")))
      .returning({ id: user.id });
    userDisabled = disabled.length > 0;
    sessionsRevoked = await revokeAllSessionsForUser(db, grant.userId);
  }

  const snapshot: GrantSnapshot = {
    grantId: grant.id,
    userId: grant.userId,
    campusId: grant.campusId!,
    title: grant.title!,
  };
  return {
    before: { ...snapshot, revokedAt: null },
    after: { ...snapshot, revokedAt: now },
    userDisabled,
    sessionsRevoked,
    invitesRevoked,
  };
}

/**
 * Change a grant's title. Students of the campus may be President, VP or Other; staff may be Campus
 * Manager, Faculty Coordinator or Other (the title also selects the field audience, plan.md §4.5).
 */
export async function changeAdminTitle(
  db: Executor,
  input: { actorUserId: string; grantId: string; title: AdminTitle },
): Promise<{ before: GrantSnapshot; after: GrantSnapshot }> {
  const grant = await loadActiveGrantForUpdate(db, input.grantId);
  assertNotSelf(input.actorUserId, grant.userId);
  if (grant.title === input.title) {
    throw new RuleViolationError("That is already their title.", "title", "grant_title_unchanged");
  }
  const isStudent = await isActiveStudentOfCampus(db, grant.userId, grant.campusId!);
  const allowed: readonly string[] = isStudent ? STUDENT_ADMIN_TITLES : STAFF_ADMIN_TITLES;
  if (!allowed.includes(input.title)) {
    throw new RuleViolationError(
      isStudent
        ? "Student admins can be President, Vice President or Other."
        : "Staff admins can be Campus Manager, Faculty Coordinator or Other.",
      "title",
      "grant_title_kind",
    );
  }
  await db
    .update(roleAssignment)
    .set({ title: input.title })
    .where(eq(roleAssignment.id, grant.id));
  const before: GrantSnapshot = {
    grantId: grant.id,
    userId: grant.userId,
    campusId: grant.campusId!,
    title: grant.title!,
  };
  return { before, after: { ...before, title: input.title } };
}

/** Exposed for tests: unused, unexpired staff-invite tokens of a user. */
export async function countLiveStaffInvites(db: Executor, userId: string, now: Date = new Date()) {
  const rows = await db
    .select({ id: activationToken.id })
    .from(activationToken)
    .where(
      and(
        eq(activationToken.userId, userId),
        eq(activationToken.purpose, "staff_invite"),
        isNull(activationToken.usedAt),
        gt(activationToken.expiresAt, now),
      ),
    );
  return rows.length;
}
