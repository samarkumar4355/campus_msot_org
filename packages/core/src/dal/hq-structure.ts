// HQ campus structure (Prompt 7.2; plan.md §11.1, §9.3, §6.6, §19.2). Super Admin only: every
// function requires an HQ scope (campusIds "all", audience super_admin) from `scopeFor()`.
// Mutations take the caller's transaction (the `action()` wrapper's `tx`) and return before/after
// snapshots for the audit row. Authorization, Zod validation and auditing live in the web actions.
import { and, asc, count, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import { ForbiddenError, NotFoundError, type Scope } from "../authz";
import { auditedRead } from "../authz/read-audit";
import { mapConstraintErrors, RuleViolationError } from "./rules";

const { academicSession, batch, batchSessionYear, campus, enrolment, program, roleAssignment } =
  schema;
const { section, student } = schema;

/** Roster statuses that block archiving a campus ("active students", plan.md §11.1). */
export const ARCHIVE_BLOCKING_STUDENT_STATUSES = ["invited", "active"] as const;

export type CampusStatus = "active" | "inactive" | "archived";
export type BatchStatus = "active" | "graduated" | "archived";

/** Throws unless `scope` is the Super Admin's global scope. */
export function assertHqScope(scope: Scope): void {
  if (!scope || typeof scope !== "object") {
    throw new ForbiddenError("A valid authorization Scope is required.", "role_forbidden");
  }
  if (scope.campusIds !== "all" || scope.audience !== "super_admin") {
    throw new ForbiddenError("This operation is restricted to Super Admin.", "super_admin_only");
  }
}

// ── Reads ───────────────────────────────────────────────────────────────────────────────────────

export interface HqCampusRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly displayLabel: string | null;
  readonly city: string | null;
  readonly state: string | null;
  readonly description: string | null;
  readonly status: CampusStatus;
  /** Every roster row of the campus, whatever its status. */
  readonly studentCount: number;
  /** Students with status invited or active (they block archiving). */
  readonly activeStudentCount: number;
  /** Campus-admin grants with `revoked_at IS NULL`. */
  readonly activeAdminCount: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

// Correlated subqueries spell out table-qualified columns: in a single-table select Drizzle renders
// column references unqualified, and "id" would then bind to the subquery's own table.
function campusCountsSelection() {
  return {
    studentCount: sql<number>`(select count(*)::int from ${student} where ${student}.campus_id = ${campus}.id)`,
    activeStudentCount: sql<number>`(select count(*)::int from ${student} where ${student}.campus_id = ${campus}.id and ${student}.status in ('invited', 'active'))`,
    activeAdminCount: sql<number>`(select count(*)::int from ${roleAssignment} where ${roleAssignment}.campus_id = ${campus}.id and ${roleAssignment}.role = 'campus_admin' and ${roleAssignment}.revoked_at is null)`,
  };
}

const campusColumns = {
  id: campus.id,
  slug: campus.slug,
  name: campus.name,
  displayLabel: campus.displayLabel,
  city: campus.city,
  state: campus.state,
  description: campus.description,
  status: campus.status,
  createdAt: campus.createdAt,
  updatedAt: campus.updatedAt,
};

/**
 * Every campus with its roster and admin counts. `campusId` narrows the list (the HQ campus
 * selector is a filter only, DS-5; the scope stays global).
 */
export async function listHqCampuses(
  scope: Scope,
  params: { campusId?: string | null } = {},
  db: Executor = getDb(),
): Promise<HqCampusRow[]> {
  assertHqScope(scope);
  return db
    .select({ ...campusColumns, ...campusCountsSelection() })
    .from(campus)
    .where(params.campusId ? eq(campus.id, params.campusId) : undefined)
    .orderBy(asc(campus.name));
}

/** One campus by slug (any status), or null. */
export async function getHqCampusBySlug(
  scope: Scope,
  slug: string,
  db: Executor = getDb(),
): Promise<HqCampusRow | null> {
  return auditedRead(scope, slug, db, async () => {
    assertHqScope(scope);
    const normalized = slug.trim().toLowerCase();
    if (!normalized) return null;
    const [row] = await db
      .select({ ...campusColumns, ...campusCountsSelection() })
      .from(campus)
      .where(eq(campus.slug, normalized))
      .limit(1);
    return row ?? null;
  });
}

export interface HqCampusOption {
  readonly id: string;
  readonly slug: string;
  readonly label: string;
  readonly status: CampusStatus;
}

/** Campuses for HQ selectors. Archived campuses are hidden from selectors (plan.md §19.2). */
export async function listHqCampusOptions(
  scope: Scope,
  db: Executor = getDb(),
): Promise<HqCampusOption[]> {
  assertHqScope(scope);
  const rows = await db
    .select({
      id: campus.id,
      slug: campus.slug,
      name: campus.name,
      displayLabel: campus.displayLabel,
      status: campus.status,
    })
    .from(campus)
    .where(ne(campus.status, "archived"))
    .orderBy(asc(campus.name));
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    label: r.displayLabel ?? r.name,
    status: r.status,
  }));
}

export interface ArchiveBlockers {
  readonly activeStudents: number;
  readonly activeAdminGrants: number;
}

/** What still prevents archiving a campus (plan.md §11.1, §19.2). */
export async function getCampusArchiveBlockers(
  db: Executor,
  campusId: string,
): Promise<ArchiveBlockers> {
  const [students] = await db
    .select({ n: count() })
    .from(student)
    .where(
      and(
        eq(student.campusId, campusId),
        inArray(student.status, [...ARCHIVE_BLOCKING_STUDENT_STATUSES]),
      ),
    );
  const [grants] = await db
    .select({ n: count() })
    .from(roleAssignment)
    .where(
      and(
        eq(roleAssignment.campusId, campusId),
        eq(roleAssignment.role, "campus_admin"),
        isNull(roleAssignment.revokedAt),
      ),
    );
  return { activeStudents: students?.n ?? 0, activeAdminGrants: grants?.n ?? 0 };
}

export interface HqSessionRow {
  readonly id: string;
  readonly label: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly isCurrent: boolean;
}

/** Academic sessions are global (shared by every campus, plan.md §9.3). Newest first. */
export async function listHqSessions(
  scope: Scope,
  db: Executor = getDb(),
): Promise<HqSessionRow[]> {
  assertHqScope(scope);
  return db
    .select({
      id: academicSession.id,
      label: academicSession.label,
      startsOn: academicSession.startsOn,
      endsOn: academicSession.endsOn,
      isCurrent: academicSession.isCurrent,
    })
    .from(academicSession)
    .orderBy(desc(academicSession.startsOn));
}

export interface HqProgramRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly durationYears: number;
}

export async function listHqPrograms(
  scope: Scope,
  db: Executor = getDb(),
): Promise<HqProgramRow[]> {
  assertHqScope(scope);
  return db
    .select({
      id: program.id,
      code: program.code,
      name: program.name,
      durationYears: program.durationYears,
    })
    .from(program)
    .orderBy(asc(program.code));
}

export interface HqBatchRow {
  readonly id: string;
  readonly campusId: string;
  readonly programId: string | null;
  readonly programCode: string | null;
  readonly startYear: number;
  readonly endYear: number;
  readonly label: string;
  readonly status: BatchStatus;
  readonly sectionCount: number;
  readonly activeEnrolmentCount: number;
}

export async function listHqCampusBatches(
  scope: Scope,
  campusId: string,
  db: Executor = getDb(),
): Promise<HqBatchRow[]> {
  assertHqScope(scope);
  return db
    .select({
      id: batch.id,
      campusId: batch.campusId,
      programId: batch.programId,
      programCode: program.code,
      startYear: batch.startYear,
      endYear: batch.endYear,
      label: batch.label,
      status: batch.status,
      sectionCount: sql<number>`(select count(*)::int from ${section} where ${section}.batch_id = ${batch}.id)`,
      activeEnrolmentCount: sql<number>`(select count(*)::int from ${enrolment} where ${enrolment}.batch_id = ${batch}.id and ${enrolment}.is_active)`,
    })
    .from(batch)
    .leftJoin(program, eq(program.id, batch.programId))
    .where(eq(batch.campusId, campusId))
    .orderBy(desc(batch.startYear), asc(batch.label));
}

export interface HqSectionRow {
  readonly id: string;
  readonly batchId: string;
  readonly batchLabel: string;
  readonly code: string;
  readonly activeEnrolmentCount: number;
  readonly totalEnrolmentCount: number;
}

export async function listHqCampusSections(
  scope: Scope,
  campusId: string,
  db: Executor = getDb(),
): Promise<HqSectionRow[]> {
  assertHqScope(scope);
  return db
    .select({
      id: section.id,
      batchId: section.batchId,
      batchLabel: batch.label,
      code: section.code,
      activeEnrolmentCount: sql<number>`(select count(*)::int from ${enrolment} where ${enrolment}.section_id = ${section}.id and ${enrolment}.is_active)`,
      totalEnrolmentCount: sql<number>`(select count(*)::int from ${enrolment} where ${enrolment}.section_id = ${section}.id)`,
    })
    .from(section)
    .innerJoin(batch, eq(batch.id, section.batchId))
    .where(eq(batch.campusId, campusId))
    .orderBy(desc(batch.startYear), asc(section.code));
}

export interface YearMapEntry {
  readonly batchId: string;
  readonly sessionId: string;
  readonly yearOfStudy: number;
}

/** Year of study per (batch, session) for one campus's batches. */
export async function getCampusYearMap(
  scope: Scope,
  campusId: string,
  db: Executor = getDb(),
): Promise<YearMapEntry[]> {
  assertHqScope(scope);
  return db
    .select({
      batchId: batchSessionYear.batchId,
      sessionId: batchSessionYear.sessionId,
      yearOfStudy: batchSessionYear.yearOfStudy,
    })
    .from(batchSessionYear)
    .innerJoin(batch, eq(batch.id, batchSessionYear.batchId))
    .where(eq(batch.campusId, campusId));
}

export interface YearProposal {
  readonly batchId: string;
  readonly campusId: string;
  readonly campusLabel: string;
  readonly batchLabel: string;
  /** Year in the session that is current now (null if none or not mapped). */
  readonly currentYear: number | null;
  /** Year already stored for the target session, if any. */
  readonly existingYear: number | null;
  readonly proposedYear: number;
  /** `endYear - startYear`: the batch's length in years. */
  readonly durationYears: number;
  /** Proposed year is outside 1…duration (e.g. the batch has finished); unselected by default. */
  readonly outOfRange: boolean;
}

export interface SessionCurrentProposal {
  readonly session: HqSessionRow;
  readonly previous: HqSessionRow | null;
  readonly rows: readonly YearProposal[];
}

/**
 * What marking `sessionId` current would do (plan.md §11.1): each active batch of a non-archived
 * campus gets its year in the current session + 1. With no mapping, the year is derived from the
 * session's start year (`sessionStartYear - batch.startYear + 1`). An existing mapping for the
 * target session is kept. Nothing is written; HQ confirms the rows first.
 */
export async function proposeSessionCurrent(
  scope: Scope,
  sessionId: string,
  db: Executor = getDb(),
): Promise<SessionCurrentProposal> {
  assertHqScope(scope);
  const sessions = await listHqSessions(scope, db);
  const target = sessions.find((s) => s.id === sessionId);
  if (!target) throw new NotFoundError("Academic session not found.");
  const previous = sessions.find((s) => s.isCurrent && s.id !== sessionId) ?? null;

  const batches = await db
    .select({
      id: batch.id,
      campusId: batch.campusId,
      campusName: campus.name,
      campusDisplayLabel: campus.displayLabel,
      label: batch.label,
      startYear: batch.startYear,
      endYear: batch.endYear,
    })
    .from(batch)
    .innerJoin(campus, eq(campus.id, batch.campusId))
    .where(and(eq(batch.status, "active"), ne(campus.status, "archived")))
    .orderBy(asc(campus.name), desc(batch.startYear));

  const sessionIds = previous ? [target.id, previous.id] : [target.id];
  const mapped =
    batches.length === 0
      ? []
      : await db
          .select({
            batchId: batchSessionYear.batchId,
            sessionId: batchSessionYear.sessionId,
            yearOfStudy: batchSessionYear.yearOfStudy,
          })
          .from(batchSessionYear)
          .where(inArray(batchSessionYear.sessionId, sessionIds));
  const yearFor = (batchId: string, sid: string | undefined) =>
    sid
      ? (mapped.find((m) => m.batchId === batchId && m.sessionId === sid)?.yearOfStudy ?? null)
      : null;

  const targetStartYear = Number.parseInt(target.startsOn.slice(0, 4), 10);
  const rows = batches.map((b): YearProposal => {
    const currentYear = yearFor(b.id, previous?.id);
    const existingYear = yearFor(b.id, target.id);
    const derived = targetStartYear - b.startYear + 1;
    const proposedYear = existingYear ?? (currentYear !== null ? currentYear + 1 : derived);
    const durationYears = b.endYear - b.startYear;
    return {
      batchId: b.id,
      campusId: b.campusId,
      campusLabel: b.campusDisplayLabel ?? b.campusName,
      batchLabel: b.label,
      currentYear,
      existingYear,
      proposedYear,
      durationYears,
      outOfRange: proposedYear < 1 || proposedYear > Math.min(durationYears, 6),
    };
  });

  return { session: target, previous, rows };
}

// ── Campus mutations ────────────────────────────────────────────────────────────────────────────

export interface CampusInput {
  readonly name: string;
  readonly slug: string;
  readonly displayLabel: string | null;
  readonly city: string | null;
  readonly state: string | null;
  readonly description: string | null;
}

export type CampusSnapshot = Omit<
  HqCampusRow,
  "studentCount" | "activeStudentCount" | "activeAdminCount" | "createdAt" | "updatedAt"
>;

function snapshotCampus(row: typeof campus.$inferSelect): CampusSnapshot {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    displayLabel: row.displayLabel,
    city: row.city,
    state: row.state,
    description: row.description,
    status: row.status,
  };
}

const CAMPUS_CONSTRAINTS = {
  campus_slug_key: {
    message: "Another campus already uses this slug.",
    field: "slug",
    code: "campus_slug_taken",
  },
  campus_slug_format_check: {
    message: "Use 2–40 lower-case letters, digits or hyphens.",
    field: "slug",
    code: "campus_slug_format",
  },
} as const;

async function loadCampusForUpdate(db: Executor, campusId: string) {
  const [row] = await db
    .select()
    .from(campus)
    .where(eq(campus.id, campusId))
    .for("update")
    .limit(1);
  if (!row) throw new NotFoundError("Campus not found.");
  return row;
}

async function assertSlugFree(db: Executor, slug: string, exceptId?: string) {
  const [taken] = await db
    .select({ id: campus.id })
    .from(campus)
    .where(exceptId ? and(eq(campus.slug, slug), ne(campus.id, exceptId)) : eq(campus.slug, slug))
    .limit(1);
  if (taken)
    throw new RuleViolationError(
      CAMPUS_CONSTRAINTS.campus_slug_key.message,
      "slug",
      "campus_slug_taken",
    );
}

export async function createCampus(
  db: Executor,
  input: CampusInput & { readonly status: "active" | "inactive" },
): Promise<CampusSnapshot> {
  const slug = input.slug.trim().toLowerCase();
  await assertSlugFree(db, slug);
  const [row] = await mapConstraintErrors(
    () =>
      db
        .insert(campus)
        .values({
          slug,
          name: input.name,
          displayLabel: input.displayLabel,
          city: input.city,
          state: input.state,
          description: input.description,
          status: input.status,
        })
        .returning(),
    CAMPUS_CONSTRAINTS,
  );
  if (!row) throw new Error("campus insert returned no row");
  return snapshotCampus(row);
}

/**
 * Edit a campus. Archived campuses are read-only (plan.md §19.2). The slug is immutable once the
 * campus has any student (plan.md §11.1). `status` may move between active and inactive here;
 * archiving has its own preconditions ({@link setCampusStatus}).
 */
export async function updateCampus(
  db: Executor,
  campusId: string,
  input: CampusInput & { readonly status: "active" | "inactive" },
): Promise<{ before: CampusSnapshot; after: CampusSnapshot }> {
  const current = await loadCampusForUpdate(db, campusId);
  if (current.status === "archived") {
    throw new RuleViolationError(
      "Archived campuses are read-only. Restore it first to make changes.",
      undefined,
      "campus_archived",
    );
  }
  const slug = input.slug.trim().toLowerCase();
  if (slug !== current.slug) {
    const [anyStudent] = await db
      .select({ id: student.id })
      .from(student)
      .where(eq(student.campusId, campusId))
      .limit(1);
    if (anyStudent) {
      throw new RuleViolationError(
        "The slug cannot change once the campus has students.",
        "slug",
        "campus_slug_immutable",
      );
    }
    await assertSlugFree(db, slug, campusId);
  }
  const [row] = await mapConstraintErrors(
    () =>
      db
        .update(campus)
        .set({
          slug,
          name: input.name,
          displayLabel: input.displayLabel,
          city: input.city,
          state: input.state,
          description: input.description,
          status: input.status,
        })
        .where(eq(campus.id, campusId))
        .returning(),
    CAMPUS_CONSTRAINTS,
  );
  if (!row) throw new NotFoundError("Campus not found.");
  return { before: snapshotCampus(current), after: snapshotCampus(row) };
}

/**
 * Move a campus to `status`. Archiving is refused while the campus has active students or active
 * campus-admin grants (plan.md §11.1); the error lists what to resolve first. Restoring an archived
 * campus returns it to `inactive`.
 */
export async function setCampusStatus(
  db: Executor,
  campusId: string,
  status: CampusStatus,
): Promise<{ before: CampusSnapshot; after: CampusSnapshot; blockers: ArchiveBlockers | null }> {
  const current = await loadCampusForUpdate(db, campusId);
  if (current.status === status) {
    throw new RuleViolationError(
      `The campus is already ${status}.`,
      undefined,
      "campus_status_unchanged",
    );
  }
  if (current.status === "archived" && status !== "inactive") {
    throw new RuleViolationError(
      "Restore an archived campus to inactive first.",
      undefined,
      "campus_archived",
    );
  }
  let blockers: ArchiveBlockers | null = null;
  if (status === "archived") {
    blockers = await getCampusArchiveBlockers(db, campusId);
    if (blockers.activeStudents > 0 || blockers.activeAdminGrants > 0) {
      const parts: string[] = [];
      if (blockers.activeStudents > 0) {
        parts.push(
          `${blockers.activeStudents} active or invited student${blockers.activeStudents === 1 ? "" : "s"} (deactivate or transfer them)`,
        );
      }
      if (blockers.activeAdminGrants > 0) {
        parts.push(
          `${blockers.activeAdminGrants} active campus-admin grant${blockers.activeAdminGrants === 1 ? "" : "s"} (revoke them)`,
        );
      }
      throw new RuleViolationError(
        `This campus cannot be archived yet. Resolve first: ${parts.join("; ")}.`,
        undefined,
        "campus_archive_blocked",
      );
    }
  }
  const [row] = await db.update(campus).set({ status }).where(eq(campus.id, campusId)).returning();
  if (!row) throw new NotFoundError("Campus not found.");
  return { before: snapshotCampus(current), after: snapshotCampus(row), blockers };
}

// ── Sessions ────────────────────────────────────────────────────────────────────────────────────

export interface SessionInput {
  readonly label: string;
  readonly startsOn: string;
  readonly endsOn: string;
}

const SESSION_CONSTRAINTS = {
  academic_session_label_key: {
    message: "A session with this label already exists.",
    field: "label",
    code: "session_label_taken",
  },
  academic_session_dates_check: {
    message: "The end date must be after the start date.",
    field: "endsOn",
    code: "session_dates",
  },
} as const;

function assertSessionDates(input: SessionInput) {
  if (input.endsOn <= input.startsOn) {
    throw new RuleViolationError(
      SESSION_CONSTRAINTS.academic_session_dates_check.message,
      "endsOn",
      "session_dates",
    );
  }
}

export async function createSession(db: Executor, input: SessionInput): Promise<HqSessionRow> {
  assertSessionDates(input);
  const [taken] = await db
    .select({ id: academicSession.id })
    .from(academicSession)
    .where(eq(academicSession.label, input.label))
    .limit(1);
  if (taken)
    throw new RuleViolationError(
      SESSION_CONSTRAINTS.academic_session_label_key.message,
      "label",
      "session_label_taken",
    );
  const [row] = await mapConstraintErrors(
    () =>
      db
        .insert(academicSession)
        .values({ label: input.label, startsOn: input.startsOn, endsOn: input.endsOn })
        .returning(),
    SESSION_CONSTRAINTS,
  );
  if (!row) throw new Error("session insert returned no row");
  return {
    id: row.id,
    label: row.label,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    isCurrent: row.isCurrent,
  };
}

export async function updateSession(
  db: Executor,
  sessionId: string,
  input: SessionInput,
): Promise<{ before: HqSessionRow; after: HqSessionRow }> {
  assertSessionDates(input);
  const [current] = await db
    .select()
    .from(academicSession)
    .where(eq(academicSession.id, sessionId))
    .for("update")
    .limit(1);
  if (!current) throw new NotFoundError("Academic session not found.");
  const [taken] = await db
    .select({ id: academicSession.id })
    .from(academicSession)
    .where(and(eq(academicSession.label, input.label), ne(academicSession.id, sessionId)))
    .limit(1);
  if (taken)
    throw new RuleViolationError(
      SESSION_CONSTRAINTS.academic_session_label_key.message,
      "label",
      "session_label_taken",
    );
  const [row] = await mapConstraintErrors(
    () =>
      db
        .update(academicSession)
        .set({ label: input.label, startsOn: input.startsOn, endsOn: input.endsOn })
        .where(eq(academicSession.id, sessionId))
        .returning(),
    SESSION_CONSTRAINTS,
  );
  if (!row) throw new NotFoundError("Academic session not found.");
  const toRow = (r: typeof current): HqSessionRow => ({
    id: r.id,
    label: r.label,
    startsOn: r.startsOn,
    endsOn: r.endsOn,
    isCurrent: r.isCurrent,
  });
  return { before: toRow(current), after: toRow(row) };
}

export interface ConfirmedYear {
  readonly batchId: string;
  readonly yearOfStudy: number;
}

/**
 * Mark `sessionId` current and write the year-of-study rows HQ confirmed (plan.md §11.1). The
 * previous current session is cleared in the same transaction (one current session, partial unique
 * index). Every batch must exist and must not belong to an archived campus.
 */
export async function setCurrentSession(
  db: Executor,
  sessionId: string,
  rows: readonly ConfirmedYear[],
): Promise<{ previousSessionId: string | null; applied: readonly ConfirmedYear[] }> {
  const [target] = await db
    .select({ id: academicSession.id, isCurrent: academicSession.isCurrent })
    .from(academicSession)
    .where(eq(academicSession.id, sessionId))
    .for("update")
    .limit(1);
  if (!target) throw new NotFoundError("Academic session not found.");
  if (target.isCurrent) {
    throw new RuleViolationError(
      "This session is already the current session.",
      undefined,
      "session_already_current",
    );
  }
  const batchIds = [...new Set(rows.map((r) => r.batchId))];
  if (batchIds.length !== rows.length) {
    throw new RuleViolationError(
      "Each batch can appear only once.",
      undefined,
      "session_duplicate_batch",
    );
  }
  if (batchIds.length > 0) {
    const found = await db
      .select({ id: batch.id, campusStatus: campus.status })
      .from(batch)
      .innerJoin(campus, eq(campus.id, batch.campusId))
      .where(inArray(batch.id, batchIds));
    if (found.length !== batchIds.length || found.some((b) => b.campusStatus === "archived")) {
      throw new RuleViolationError(
        "One of the selected batches no longer exists or belongs to an archived campus. Reload and try again.",
        undefined,
        "session_unknown_batch",
      );
    }
  }

  const [previous] = await db
    .update(academicSession)
    .set({ isCurrent: false })
    .where(eq(academicSession.isCurrent, true))
    .returning({ id: academicSession.id });
  await db
    .update(academicSession)
    .set({ isCurrent: true })
    .where(eq(academicSession.id, sessionId));

  if (rows.length > 0) {
    await db
      .insert(batchSessionYear)
      .values(rows.map((r) => ({ batchId: r.batchId, sessionId, yearOfStudy: r.yearOfStudy })))
      .onConflictDoUpdate({
        target: [batchSessionYear.batchId, batchSessionYear.sessionId],
        set: { yearOfStudy: sql`excluded.year_of_study` },
      });
  }
  return { previousSessionId: previous?.id ?? null, applied: rows };
}

// ── Batches and the year map ────────────────────────────────────────────────────────────────────

export interface BatchInput {
  readonly startYear: number;
  readonly endYear: number;
  readonly programId: string | null;
  readonly label: string | null;
  readonly status: BatchStatus;
}

export type BatchSnapshot = Pick<
  HqBatchRow,
  "id" | "campusId" | "programId" | "startYear" | "endYear" | "label" | "status"
>;

const BATCH_CONSTRAINTS = {
  batch_campus_program_start_year_key: {
    message: "This campus already has a batch for that program and start year.",
    field: "startYear",
    code: "batch_duplicate",
  },
  batch_years_check: {
    message: "The end year must be after the start year.",
    field: "endYear",
    code: "batch_years",
  },
  batch_start_year_range_check: {
    message: "The start year must be between 2000 and 2100.",
    field: "startYear",
    code: "batch_start_year",
  },
} as const;

function snapshotBatch(row: typeof batch.$inferSelect): BatchSnapshot {
  return {
    id: row.id,
    campusId: row.campusId,
    programId: row.programId,
    startYear: row.startYear,
    endYear: row.endYear,
    label: row.label,
    status: row.status,
  };
}

/** Default label "2025–2029" (en dash, as in the seed). */
export function defaultBatchLabel(startYear: number, endYear: number): string {
  return `${startYear}–${endYear}`;
}

async function assertCampusWritable(db: Executor, campusId: string) {
  const [row] = await db
    .select({ status: campus.status })
    .from(campus)
    .where(eq(campus.id, campusId))
    .limit(1);
  if (!row) throw new NotFoundError("Campus not found.");
  if (row.status === "archived") {
    throw new RuleViolationError("Archived campuses are read-only.", undefined, "campus_archived");
  }
}

async function assertProgramExists(db: Executor, programId: string | null) {
  if (!programId) return;
  const [row] = await db
    .select({ id: program.id })
    .from(program)
    .where(eq(program.id, programId))
    .limit(1);
  if (!row)
    throw new RuleViolationError("Choose a program from the list.", "programId", "batch_program");
}

function assertBatchYears(input: BatchInput) {
  if (input.endYear <= input.startYear) {
    throw new RuleViolationError(
      BATCH_CONSTRAINTS.batch_years_check.message,
      "endYear",
      "batch_years",
    );
  }
}

async function assertBatchUnique(
  db: Executor,
  campusId: string,
  input: BatchInput,
  exceptId?: string,
) {
  const conditions = [
    eq(batch.campusId, campusId),
    eq(batch.startYear, input.startYear),
    input.programId ? eq(batch.programId, input.programId) : isNull(batch.programId),
  ];
  if (exceptId) conditions.push(ne(batch.id, exceptId));
  const [dup] = await db
    .select({ id: batch.id })
    .from(batch)
    .where(and(...conditions))
    .limit(1);
  if (dup) {
    throw new RuleViolationError(
      BATCH_CONSTRAINTS.batch_campus_program_start_year_key.message,
      "startYear",
      "batch_duplicate",
    );
  }
}

export async function createBatch(
  db: Executor,
  campusId: string,
  input: BatchInput,
): Promise<BatchSnapshot> {
  assertBatchYears(input);
  await assertCampusWritable(db, campusId);
  await assertProgramExists(db, input.programId);
  await assertBatchUnique(db, campusId, input);
  const [row] = await mapConstraintErrors(
    () =>
      db
        .insert(batch)
        .values({
          campusId,
          programId: input.programId,
          startYear: input.startYear,
          endYear: input.endYear,
          label: input.label ?? defaultBatchLabel(input.startYear, input.endYear),
          status: input.status,
        })
        .returning(),
    BATCH_CONSTRAINTS,
  );
  if (!row) throw new Error("batch insert returned no row");
  return snapshotBatch(row);
}

async function loadBatchForUpdate(db: Executor, batchId: string) {
  const [row] = await db.select().from(batch).where(eq(batch.id, batchId)).for("update").limit(1);
  if (!row) throw new NotFoundError("Batch not found.");
  return row;
}

export async function updateBatch(
  db: Executor,
  batchId: string,
  input: BatchInput,
): Promise<{ before: BatchSnapshot; after: BatchSnapshot }> {
  assertBatchYears(input);
  const current = await loadBatchForUpdate(db, batchId);
  await assertCampusWritable(db, current.campusId);
  await assertProgramExists(db, input.programId);
  await assertBatchUnique(db, current.campusId, input, batchId);
  const [row] = await mapConstraintErrors(
    () =>
      db
        .update(batch)
        .set({
          programId: input.programId,
          startYear: input.startYear,
          endYear: input.endYear,
          label: input.label ?? defaultBatchLabel(input.startYear, input.endYear),
          status: input.status,
        })
        .where(eq(batch.id, batchId))
        .returning(),
    BATCH_CONSTRAINTS,
  );
  if (!row) throw new NotFoundError("Batch not found.");
  return { before: snapshotBatch(current), after: snapshotBatch(row) };
}

/**
 * Set (or clear, with `yearOfStudy` null) one batch's year of study for a session. Returns the
 * previous value for the audit row.
 */
export async function setBatchYear(
  db: Executor,
  input: { batchId: string; sessionId: string; yearOfStudy: number | null },
): Promise<{ campusId: string; before: number | null; after: number | null }> {
  const current = await loadBatchForUpdate(db, input.batchId);
  await assertCampusWritable(db, current.campusId);
  const [session] = await db
    .select({ id: academicSession.id })
    .from(academicSession)
    .where(eq(academicSession.id, input.sessionId))
    .limit(1);
  if (!session)
    throw new RuleViolationError("Choose a session from the list.", "sessionId", "year_session");
  const where = and(
    eq(batchSessionYear.batchId, input.batchId),
    eq(batchSessionYear.sessionId, input.sessionId),
  );
  const [existing] = await db
    .select({ year: batchSessionYear.yearOfStudy })
    .from(batchSessionYear)
    .where(where)
    .limit(1);
  if (input.yearOfStudy === null) {
    if (existing) await db.delete(batchSessionYear).where(where);
  } else {
    await db
      .insert(batchSessionYear)
      .values({
        batchId: input.batchId,
        sessionId: input.sessionId,
        yearOfStudy: input.yearOfStudy,
      })
      .onConflictDoUpdate({
        target: [batchSessionYear.batchId, batchSessionYear.sessionId],
        set: { yearOfStudy: input.yearOfStudy },
      });
  }
  return { campusId: current.campusId, before: existing?.year ?? null, after: input.yearOfStudy };
}

// ── Sections ────────────────────────────────────────────────────────────────────────────────────

export interface SectionSnapshot {
  readonly id: string;
  readonly batchId: string;
  readonly campusId: string;
  readonly code: string;
}

const SECTION_CONSTRAINTS = {
  section_batch_code_key: {
    message: "This batch already has a section with that code.",
    field: "code",
    code: "section_duplicate",
  },
  section_code_length_check: {
    message: "Use 1–16 characters.",
    field: "code",
    code: "section_code",
  },
} as const;

async function assertSectionCodeFree(
  db: Executor,
  batchId: string,
  code: string,
  exceptId?: string,
) {
  const conditions = [eq(section.batchId, batchId), sql`lower(${section.code}) = lower(${code})`];
  if (exceptId) conditions.push(ne(section.id, exceptId));
  const [dup] = await db
    .select({ id: section.id })
    .from(section)
    .where(and(...conditions))
    .limit(1);
  if (dup)
    throw new RuleViolationError(
      SECTION_CONSTRAINTS.section_batch_code_key.message,
      "code",
      "section_duplicate",
    );
}

/** Create a section in `batchId`; `campusId` must own the batch (a stale or tampered form → 404). */
export async function createSection(
  db: Executor,
  input: { campusId: string; batchId: string; code: string },
): Promise<SectionSnapshot> {
  const owner = await loadBatchForUpdate(db, input.batchId);
  if (owner.campusId !== input.campusId) throw new NotFoundError("Batch not found.");
  await assertCampusWritable(db, owner.campusId);
  await assertSectionCodeFree(db, input.batchId, input.code);
  const [row] = await mapConstraintErrors(
    () => db.insert(section).values({ batchId: input.batchId, code: input.code }).returning(),
    SECTION_CONSTRAINTS,
  );
  if (!row) throw new Error("section insert returned no row");
  return { id: row.id, batchId: row.batchId, campusId: owner.campusId, code: row.code };
}

async function loadSectionForUpdate(db: Executor, sectionId: string) {
  const [row] = await db
    .select({
      id: section.id,
      batchId: section.batchId,
      code: section.code,
      campusId: batch.campusId,
    })
    .from(section)
    .innerJoin(batch, eq(batch.id, section.batchId))
    .where(eq(section.id, sectionId))
    .for("update", { of: section })
    .limit(1);
  if (!row) throw new NotFoundError("Section not found.");
  return row;
}

export async function renameSection(
  db: Executor,
  sectionId: string,
  code: string,
): Promise<{ before: SectionSnapshot; after: SectionSnapshot }> {
  const current = await loadSectionForUpdate(db, sectionId);
  await assertCampusWritable(db, current.campusId);
  await assertSectionCodeFree(db, current.batchId, code, sectionId);
  await mapConstraintErrors(
    () => db.update(section).set({ code }).where(eq(section.id, sectionId)),
    SECTION_CONSTRAINTS,
  );
  return { before: current, after: { ...current, code } };
}

/** Delete a section that no enrolment (current or past) references. */
export async function deleteSection(db: Executor, sectionId: string): Promise<SectionSnapshot> {
  const current = await loadSectionForUpdate(db, sectionId);
  await assertCampusWritable(db, current.campusId);
  const [used] = await db
    .select({ id: enrolment.id })
    .from(enrolment)
    .where(eq(enrolment.sectionId, sectionId))
    .limit(1);
  if (used) {
    throw new RuleViolationError(
      "This section has enrolment history and cannot be deleted. Rename it instead.",
      undefined,
      "section_in_use",
    );
  }
  await db.delete(section).where(eq(section.id, sectionId));
  return current;
}
