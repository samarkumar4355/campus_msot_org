/**
 * Platform handles and profile links (Prompt 10.2; plan.md §9.5, §11.2, §12.7, §4.3 "Platform
 * handles"). One service for the three writers:
 *
 * - the student (own profile; onboarding and Edit Profile): `setOwnHandle`, `unlinkOwnHandle`;
 * - campus admins (own campus) and HQ (all): `correctStudentHandle`, also used by the CSV import;
 * - reads for the admin student detail: `listStudentHandles`, `listHandleConflicts`.
 *
 * Rules: one active handle per platform per student, and one active student per (platform,
 * handle). Changing a handle deactivates the old row (history kept); a case-only change keeps the
 * row. GitHub rows start with `ownership_verified_at = NULL` until ownership is proven. LinkedIn
 * is stored on `student_profile.linkedin_url` (it has no `external_account` platform); GitHub is
 * also mirrored to `student_profile.github_url`, which PROF-01 completion reads.
 */
import { and, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import { ForbiddenError, NotFoundError, type Scope } from "../authz";
import { clearGithubCurrent } from "../oss/store";
import {
  isExternalAccountPlatform,
  normalizePlatformHandle,
  PLATFORM_LABELS,
  type ExternalAccountPlatform,
  type NormalizedHandle,
  type ProfileHandlePlatform,
} from "../profiles";
import { enqueueStudentRecompute } from "../scoring/recompute";
import { archiveCodeforcesMetrics, enqueueCodeforcesSync } from "../sync/codeforces";
import { validateCodeforcesLink } from "../sync/codeforces-client";
import { enqueueGithubSync } from "../sync/github";
import { assertValidScope } from "./index";
import { consumeProfileSave } from "./profile-rate-limit";
import { pgErrorInfo, RuleViolationError } from "./rules";

const { externalAccount, handleConflict, student, studentProfile } = schema;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Shown to a student whose claim collides with another student's active handle (plan.md §11.2). */
export const HANDLE_CONFLICT_MESSAGE = "This handle is already linked. Contact your campus admin.";

/** Platforms a student must keep linked (PROF-01); they can change these but not remove them. */
export const REQUIRED_HANDLE_PLATFORMS: readonly ProfileHandlePlatform[] = [
  "github",
  "linkedin",
  "leetcode",
];

export interface HandleSnapshot {
  readonly handle: string;
  readonly url: string;
}

export interface HandleChangeResult {
  readonly status: "linked" | "changed" | "unlinked" | "unchanged";
  readonly studentId: string;
  readonly campusId: string;
  readonly platform: ProfileHandlePlatform;
  readonly before: HandleSnapshot | null;
  readonly after: HandleSnapshot | null;
}

export interface HandleConflictResult {
  readonly status: "conflict";
  readonly studentId: string;
  readonly campusId: string;
  readonly platform: ExternalAccountPlatform;
  readonly attempted: HandleSnapshot;
  readonly holder: {
    readonly studentId: string;
    readonly campusId: string;
    readonly rollNo: string;
  };
  /** The admin-visible flag (self-service claims only). */
  readonly conflictId: string | null;
}

export type SetHandleResult = HandleChangeResult | HandleConflictResult;

interface TargetStudent {
  readonly id: string;
  readonly campusId: string;
}

function snapshot(
  value: { handle: string; url: string } | null | undefined,
): HandleSnapshot | null {
  return value ? { handle: value.handle, url: value.url } : null;
}

/** Handle shown for a stored LinkedIn URL (the URL is all we keep). */
function linkedinSnapshot(url: string | null | undefined): HandleSnapshot | null {
  if (!url) return null;
  const parsed = normalizePlatformHandle("linkedin", url);
  return parsed.ok ? snapshot(parsed.value) : { handle: url, url };
}

async function findActiveHolder(
  tx: Executor,
  platform: ExternalAccountPlatform,
  handleNormalized: string,
  exceptStudentId: string,
) {
  const [holder] = await tx
    .select({
      studentId: externalAccount.studentId,
      campusId: student.campusId,
      rollNo: student.rollNo,
    })
    .from(externalAccount)
    .innerJoin(student, eq(student.id, externalAccount.studentId))
    .where(
      and(
        eq(externalAccount.platform, platform),
        eq(externalAccount.handleNormalized, handleNormalized),
        eq(externalAccount.active, true),
        ne(externalAccount.studentId, exceptStudentId),
      ),
    )
    .limit(1);
  return holder ?? null;
}

async function setLinkedin(
  tx: Executor,
  target: TargetStudent,
  value: NormalizedHandle | null,
): Promise<HandleChangeResult> {
  const [profileRow] = await tx
    .select({ linkedinUrl: studentProfile.linkedinUrl })
    .from(studentProfile)
    .where(eq(studentProfile.studentId, target.id))
    .for("update")
    .limit(1);
  const beforeUrl = profileRow?.linkedinUrl ?? null;
  const nextUrl = value?.url ?? null;
  const base = { studentId: target.id, campusId: target.campusId, platform: "linkedin" as const };
  if (beforeUrl === nextUrl) {
    const same = linkedinSnapshot(beforeUrl);
    return { ...base, status: "unchanged", before: same, after: same };
  }
  await tx
    .insert(studentProfile)
    .values({ studentId: target.id, linkedinUrl: nextUrl })
    .onConflictDoUpdate({ target: studentProfile.studentId, set: { linkedinUrl: nextUrl } });
  return {
    ...base,
    status: !nextUrl ? "unlinked" : beforeUrl ? "changed" : "linked",
    before: linkedinSnapshot(beforeUrl),
    after: snapshot(value),
  };
}

async function mirrorGithubUrl(tx: Executor, studentId: string, url: string | null): Promise<void> {
  await tx
    .insert(studentProfile)
    .values({ studentId, githubUrl: url })
    .onConflictDoUpdate({ target: studentProfile.studentId, set: { githubUrl: url } });
}

/**
 * Link, change or unlink one handle for `target` (no authorization here: callers check scope).
 * Returns `conflict` instead of writing when another active student holds the handle.
 */
async function applyHandle(
  tx: Executor,
  target: TargetStudent,
  platform: ProfileHandlePlatform,
  value: NormalizedHandle | null,
): Promise<SetHandleResult> {
  if (!isExternalAccountPlatform(platform)) return setLinkedin(tx, target, value);

  const base = { studentId: target.id, campusId: target.campusId, platform };
  const [current] = await tx
    .select()
    .from(externalAccount)
    .where(
      and(
        eq(externalAccount.studentId, target.id),
        eq(externalAccount.platform, platform),
        eq(externalAccount.active, true),
      ),
    )
    .for("update")
    .limit(1);
  const before = current ? { handle: current.handle, url: current.profileUrl } : null;

  if (!value) {
    if (!current) return { ...base, status: "unchanged", before: null, after: null };
    if (platform === "codeforces") await archiveCodeforcesMetrics(tx, target.id);
    await tx
      .update(externalAccount)
      .set({ active: false })
      .where(eq(externalAccount.id, current.id));
    if (platform === "github") {
      await clearGithubCurrent(tx, target.id);
      await mirrorGithubUrl(tx, target.id, null);
    }
    await enqueueStudentRecompute(target.id, tx);
    return { ...base, status: "unlinked", before, after: null };
  }

  const after = snapshot(value)!;
  if (current && current.handleNormalized.toLowerCase() === value.handleNormalized) {
    // Same account (case-only or URL-form change): keep the row, its ownership and history.
    if (current.handle === value.handle && current.profileUrl === value.url) {
      return { ...base, status: "unchanged", before, after: before };
    }
    await tx
      .update(externalAccount)
      .set({ handle: value.handle, profileUrl: value.url })
      .where(eq(externalAccount.id, current.id));
    if (platform === "github") await mirrorGithubUrl(tx, target.id, value.url);
    await enqueueStudentRecompute(target.id, tx);
    return { ...base, status: "changed", before, after };
  }

  const holder = await findActiveHolder(tx, platform, value.handleNormalized, target.id);
  if (holder) {
    return { ...base, status: "conflict", attempted: after, holder, conflictId: null };
  }

  if (platform === "codeforces" && (await validateCodeforcesLink(value.handle)) === "not_found") {
    throw new RuleViolationError(
      "Codeforces profile not found: check your handle.",
      "codeforces",
      "handle_not_found",
    );
  }

  try {
    // Savepoint: a unique violation from a concurrent claim must not abort the caller's transaction.
    await tx.transaction(async (sp) => {
      if (platform === "codeforces") await archiveCodeforcesMetrics(sp, target.id);
      if (platform === "github") await clearGithubCurrent(sp, target.id);
      if (current) {
        await sp
          .update(externalAccount)
          .set({ active: false })
          .where(eq(externalAccount.id, current.id));
      }
      const [created] = await sp
        .insert(externalAccount)
        .values({
          studentId: target.id,
          platform,
          handle: value.handle,
          handleNormalized: value.handleNormalized,
          profileUrl: value.url,
          platformUserId: null,
          ownershipVerifiedAt: null,
          active: true,
        })
        .returning({ id: externalAccount.id });
      if (platform === "codeforces" && created) await enqueueCodeforcesSync(sp, created.id);
      if (platform === "github" && created) await enqueueGithubSync(sp, target.id);
    });
  } catch (error) {
    const info = pgErrorInfo(error);
    if (info?.constraint === "external_account_platform_handle_active_idx") {
      const raced = await findActiveHolder(tx, platform, value.handleNormalized, target.id);
      if (raced) {
        return { ...base, status: "conflict", attempted: after, holder: raced, conflictId: null };
      }
    }
    throw error;
  }
  if (platform === "github") await mirrorGithubUrl(tx, target.id, value.url);
  await enqueueStudentRecompute(target.id, tx);
  return { ...base, status: current ? "changed" : "linked", before, after };
}

function normalizeOrThrow(platform: ProfileHandlePlatform, input: string): NormalizedHandle {
  const result = normalizePlatformHandle(platform, input);
  if (!result.ok) throw new RuleViolationError(result.error.message, "handle", result.error.code);
  return result.value;
}

// ── Student (own profile) ────────────────────────────────────────────────────────────────────

async function loadOwnStudent(scope: Scope, tx: Executor): Promise<TargetStudent> {
  assertValidScope(scope);
  if (!scope.ownStudentId) {
    throw new ForbiddenError("A linked student record is required.", "no_student_record");
  }
  const [row] = await tx
    .select({ id: student.id, campusId: student.campusId, status: student.status })
    .from(student)
    .where(eq(student.id, scope.ownStudentId))
    .for("update")
    .limit(1);
  if (!row) throw new NotFoundError("Student not found.");
  if (row.status !== "active") {
    throw new ForbiddenError("Student account is not active.", "student_inactive");
  }
  return row;
}

export interface SetOwnHandleInput {
  readonly platform: ProfileHandlePlatform;
  /** Handle or profile URL as typed; normalised here (client-side normalisation is not trusted). */
  readonly input: string;
}

/**
 * The signed-in student links or changes one of their own handles. The student comes only from
 * `scope.ownStudentId`. A conflict is not written: it raises an admin-visible `handle_conflict`
 * flag and returns `conflict` (the caller shows {@link HANDLE_CONFLICT_MESSAGE}).
 */
export async function setOwnHandle(
  scope: Scope,
  tx: Executor,
  input: SetOwnHandleInput,
): Promise<SetHandleResult> {
  const target = await loadOwnStudent(scope, tx);
  const value = normalizeOrThrow(input.platform, input.input);
  await consumeProfileSave(target.id, tx);
  const result = await applyHandle(tx, target, input.platform, value);
  if (result.status !== "conflict") return result;

  const [flag] = await tx
    .insert(handleConflict)
    .values({
      claimantStudentId: target.id,
      claimantCampusId: target.campusId,
      holderStudentId: result.holder.studentId,
      holderCampusId: result.holder.campusId,
      platform: result.platform,
      handleNormalized: value.handleNormalized,
      attemptedHandle: value.handle,
    })
    .onConflictDoNothing()
    .returning({ id: handleConflict.id });
  let conflictId = flag?.id ?? null;
  if (!conflictId) {
    const [open] = await tx
      .select({ id: handleConflict.id })
      .from(handleConflict)
      .where(
        and(
          eq(handleConflict.claimantStudentId, target.id),
          eq(handleConflict.platform, result.platform),
          eq(handleConflict.handleNormalized, value.handleNormalized),
          isNull(handleConflict.resolvedAt),
        ),
      )
      .limit(1);
    conflictId = open?.id ?? null;
  }
  return { ...result, conflictId };
}

/** The signed-in student removes an optional handle. Required ones (PROF-01) can only be changed. */
export async function unlinkOwnHandle(
  scope: Scope,
  tx: Executor,
  input: { readonly platform: ProfileHandlePlatform },
): Promise<HandleChangeResult> {
  const target = await loadOwnStudent(scope, tx);
  if (REQUIRED_HANDLE_PLATFORMS.includes(input.platform)) {
    throw new RuleViolationError(
      `${PLATFORM_LABELS[input.platform]} is required. Change it to the right account instead of removing it.`,
      "platform",
      "handle_required",
    );
  }
  await consumeProfileSave(target.id, tx);
  const result = await applyHandle(tx, target, input.platform, null);
  if (result.status === "conflict") throw new Error("unlink cannot conflict");
  return result;
}

// ── Campus admin / HQ correction (also used by the CSV import) ───────────────────────────────

function assertAdminOrHq(scope: Scope): void {
  assertValidScope(scope);
  if (
    scope.audience !== "campus_admin_staff" &&
    scope.audience !== "campus_admin_student" &&
    scope.audience !== "super_admin"
  ) {
    throw new ForbiddenError(
      "Handle correction requires Campus Admin or HQ scope.",
      "role_forbidden",
    );
  }
}

async function loadScopedStudent(scope: Scope, tx: Executor, studentId: string) {
  assertAdminOrHq(scope);
  if (!UUID_RE.test(studentId)) throw new NotFoundError("Student not found.");
  const [row] = await tx
    .select({ id: student.id, campusId: student.campusId, rollNo: student.rollNo })
    .from(student)
    .where(and(eq(student.id, studentId), campusCondition(student.campusId, scope.campusIds)))
    .for("update")
    .limit(1);
  if (!row) throw new NotFoundError("Student not found.");
  return row;
}

export interface CorrectStudentHandleInput {
  readonly studentId: string;
  readonly platform: ProfileHandlePlatform;
  /** Handle or URL to set, or `null` to clear. Already-normalised values are accepted as is. */
  readonly value: string | NormalizedHandle | null;
}

/**
 * A campus admin (own campus) or HQ sets, changes or clears a student's handle (plan.md §4.3
 * "U (correction) C★"). Another campus's student → 404. A handle held by another student is refused
 * with a message naming the holder when the admin may see them.
 */
export async function correctStudentHandle(
  scope: Scope,
  tx: Executor,
  input: CorrectStudentHandleInput,
): Promise<HandleChangeResult> {
  const target = await loadScopedStudent(scope, tx, input.studentId);
  const value =
    input.value === null
      ? null
      : typeof input.value === "string"
        ? normalizeOrThrow(input.platform, input.value)
        : input.value;
  const result = await applyHandle(tx, target, input.platform, value);
  if (result.status !== "conflict") return result;

  const holderVisible =
    scope.campusIds === "all" || scope.campusIds.includes(result.holder.campusId);
  throw new RuleViolationError(
    holderVisible
      ? `${PLATFORM_LABELS[result.platform]} handle "${result.attempted.handle}" is already linked to student ${result.holder.rollNo}. Remove it there first.`
      : `${PLATFORM_LABELS[result.platform]} handle "${result.attempted.handle}" is already linked to a student on another campus. Ask Mirai HQ to resolve it.`,
    "handle",
    "handle_conflict",
  );
}

// ── Reads ────────────────────────────────────────────────────────────────────────────────────

export interface StudentHandleView {
  readonly platform: ProfileHandlePlatform;
  readonly handle: string;
  readonly url: string;
  /** GitHub only: `false` until OAuth ownership is proven (Phase 12). `null` for other platforms. */
  readonly ownershipVerified: boolean | null;
}

/** Active handles for one student (own campus for admins; own record for students). */
export async function listStudentHandles(
  scope: Scope,
  studentId: string,
  db: Executor = getDb(),
): Promise<readonly StudentHandleView[]> {
  assertValidScope(scope);
  if (!UUID_RE.test(studentId)) throw new NotFoundError("Student not found.");
  if (scope.audience === "self" && scope.ownStudentId !== studentId) {
    throw new NotFoundError("Student not found.");
  }
  const [row] = await db
    .select({ id: student.id, linkedinUrl: studentProfile.linkedinUrl })
    .from(student)
    .leftJoin(studentProfile, eq(studentProfile.studentId, student.id))
    .where(and(eq(student.id, studentId), campusCondition(student.campusId, scope.campusIds)))
    .limit(1);
  if (!row) throw new NotFoundError("Student not found.");

  const accounts = await db
    .select({
      platform: externalAccount.platform,
      handle: externalAccount.handle,
      profileUrl: externalAccount.profileUrl,
      ownershipVerifiedAt: externalAccount.ownershipVerifiedAt,
    })
    .from(externalAccount)
    .where(and(eq(externalAccount.studentId, studentId), eq(externalAccount.active, true)));

  const views: StudentHandleView[] = accounts.map((a) => ({
    platform: a.platform,
    handle: a.handle,
    url: a.profileUrl,
    ownershipVerified: a.platform === "github" ? a.ownershipVerifiedAt !== null : null,
  }));
  const linkedin = linkedinSnapshot(row.linkedinUrl);
  if (linkedin) views.push({ platform: "linkedin", ...linkedin, ownershipVerified: null });
  const order = new Map(
    (
      ["github", "linkedin", "leetcode", "codeforces", "codechef", "gfg", "hackerrank"] as const
    ).map((p, i) => [p, i]),
  );
  return views.sort((a, b) => (order.get(a.platform) ?? 99) - (order.get(b.platform) ?? 99));
}

export interface HandleConflictView {
  readonly id: string;
  readonly platform: ExternalAccountPlatform;
  readonly attemptedHandle: string;
  readonly createdAt: Date;
  readonly role: "claimant" | "holder";
  /** The other student, when they are inside the viewer's scope; otherwise `null` (another campus). */
  readonly otherStudent: {
    readonly id: string;
    readonly rollNo: string;
    readonly fullName: string;
  } | null;
}

/** Open conflict flags involving `studentId` (as claimant or holder), for the admin detail page. */
export async function listHandleConflicts(
  scope: Scope,
  studentId: string,
  db: Executor = getDb(),
): Promise<readonly HandleConflictView[]> {
  assertAdminOrHq(scope);
  if (!UUID_RE.test(studentId)) throw new NotFoundError("Student not found.");
  const [visible] = await db
    .select({ id: student.id })
    .from(student)
    .where(and(eq(student.id, studentId), campusCondition(student.campusId, scope.campusIds)))
    .limit(1);
  if (!visible) throw new NotFoundError("Student not found.");

  const rows = await db
    .select()
    .from(handleConflict)
    .where(
      and(
        isNull(handleConflict.resolvedAt),
        or(
          eq(handleConflict.claimantStudentId, studentId),
          eq(handleConflict.holderStudentId, studentId),
        ),
      ),
    )
    .orderBy(desc(handleConflict.createdAt));
  if (rows.length === 0) return [];

  const otherIds = rows.map((r) =>
    r.claimantStudentId === studentId ? r.holderStudentId : r.claimantStudentId,
  );
  const others = await db
    .select({ id: student.id, rollNo: student.rollNo, fullName: student.fullName })
    .from(student)
    .where(and(inArray(student.id, otherIds), campusCondition(student.campusId, scope.campusIds)));
  const otherById = new Map(others.map((o) => [o.id, o]));

  return rows.map((r) => {
    const role = r.claimantStudentId === studentId ? "claimant" : "holder";
    const otherId = role === "claimant" ? r.holderStudentId : r.claimantStudentId;
    return {
      id: r.id,
      platform: r.platform,
      attemptedHandle: r.attemptedHandle,
      createdAt: r.createdAt,
      role,
      otherStudent: otherById.get(otherId) ?? null,
    };
  });
}

/** Mark an open conflict flag resolved (an admin of either student's campus, or HQ). */
export async function resolveHandleConflict(
  scope: Scope,
  tx: Executor,
  input: {
    readonly conflictId: string;
    readonly actorUserId: string;
    readonly note: string | null;
  },
) {
  assertAdminOrHq(scope);
  if (!UUID_RE.test(input.conflictId)) throw new NotFoundError("Conflict not found.");
  const [row] = await tx
    .select()
    .from(handleConflict)
    .where(
      and(
        eq(handleConflict.id, input.conflictId),
        or(
          campusCondition(handleConflict.claimantCampusId, scope.campusIds),
          campusCondition(handleConflict.holderCampusId, scope.campusIds),
        ),
      ),
    )
    .for("update")
    .limit(1);
  if (!row) throw new NotFoundError("Conflict not found.");
  if (row.resolvedAt) {
    throw new RuleViolationError(
      "This conflict is already resolved.",
      undefined,
      "conflict_resolved",
    );
  }
  const note = input.note?.trim() || null;
  if (note && note.length > 500) {
    throw new RuleViolationError("Keep the note under 500 characters.", "note", "note_too_long");
  }
  const resolvedAt = new Date();
  await tx
    .update(handleConflict)
    .set({ resolvedAt, resolvedBy: input.actorUserId, resolutionNote: note })
    .where(eq(handleConflict.id, row.id));
  return {
    id: row.id,
    claimantStudentId: row.claimantStudentId,
    claimantCampusId: row.claimantCampusId,
    platform: row.platform,
    handleNormalized: row.handleNormalized,
    resolvedAt,
    note,
  };
}

// ── Student: several handles at once (onboarding, Edit Profile) ──────────────────────────────

export interface SetOwnHandlesResult {
  readonly studentId: string;
  readonly campusId: string;
  /** Platforms whose handle another active student holds; nothing was written when non-empty. */
  readonly conflicts: readonly ProfileHandlePlatform[];
  readonly changes: readonly HandleChangeResult[];
}

class ConcurrentHandleConflict extends Error {
  constructor(
    readonly conflict: HandleConflictResult,
    readonly value: NormalizedHandle,
  ) {
    super(HANDLE_CONFLICT_MESSAGE);
  }
}

/**
 * Set several of the signed-in student's handles in one step (onboarding steps, Edit Profile).
 * `null` unlinks. Every value is checked for conflicts first: if any handle is taken, nothing is
 * written, one admin-visible flag is raised per conflict, and the platforms are returned so the
 * form can show {@link HANDLE_CONFLICT_MESSAGE} next to each field.
 */
export async function setOwnHandles(
  scope: Scope,
  tx: Executor,
  values: Readonly<Partial<Record<ProfileHandlePlatform, NormalizedHandle | null>>>,
): Promise<SetOwnHandlesResult> {
  const target = await loadOwnStudent(scope, tx);
  const entries = Object.entries(values) as [ProfileHandlePlatform, NormalizedHandle | null][];

  const conflicts: ProfileHandlePlatform[] = [];
  for (const [platform, value] of entries) {
    if (!value || !isExternalAccountPlatform(platform)) continue;
    const holder = await findActiveHolder(tx, platform, value.handleNormalized, target.id);
    if (!holder) continue;
    conflicts.push(platform);
    await tx
      .insert(handleConflict)
      .values({
        claimantStudentId: target.id,
        claimantCampusId: target.campusId,
        holderStudentId: holder.studentId,
        holderCampusId: holder.campusId,
        platform,
        handleNormalized: value.handleNormalized,
        attemptedHandle: value.handle,
      })
      .onConflictDoNothing();
  }
  if (conflicts.length > 0) {
    return { studentId: target.id, campusId: target.campusId, conflicts, changes: [] };
  }

  const changes: HandleChangeResult[] = [];
  try {
    await tx.transaction(async (sp) => {
      for (const [platform, value] of entries) {
        const result = await applyHandle(sp, target, platform, value);
        if (result.status === "conflict") {
          if (!value) throw new Error("An unlink cannot conflict.");
          throw new ConcurrentHandleConflict(result, value);
        }
        changes.push(result);
      }
    });
  } catch (error) {
    if (!(error instanceof ConcurrentHandleConflict)) throw error;
    const { conflict, value } = error;
    await tx
      .insert(handleConflict)
      .values({
        claimantStudentId: target.id,
        claimantCampusId: target.campusId,
        holderStudentId: conflict.holder.studentId,
        holderCampusId: conflict.holder.campusId,
        platform: conflict.platform,
        handleNormalized: value.handleNormalized,
        attemptedHandle: value.handle,
      })
      .onConflictDoNothing();
    return {
      studentId: target.id,
      campusId: target.campusId,
      conflicts: [conflict.platform],
      changes: [],
    };
  }
  return { studentId: target.id, campusId: target.campusId, conflicts: [], changes };
}
