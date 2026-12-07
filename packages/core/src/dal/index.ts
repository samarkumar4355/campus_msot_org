// @campus-msot/core/dal: the ONLY data access layer `apps/web` may import. Every function
// requires a branded `Scope` constructed by `scopeFor()` inside `@campus-msot/core/authz`.
import { and, asc, eq } from "drizzle-orm";

import {
  assertCampusScope,
  countCampusStudents,
  getCampusStudent,
  getDb,
  listCampusBatches,
  listCampusSections,
  schema,
  type Executor,
  type StudentListParams,
} from "@campus-msot/db";

import { ForbiddenError, NotFoundError, project, type Scope } from "../authz";
import { auditedRead } from "../authz/read-audit";
import { getSetting } from "../settings";

export * from "./leaderboard";
export * from "./campus-overview";
export * from "./campus-operations";
export * from "./audit-feed";
export * from "./analytics-scope";
export * from "./hq-comparison";
export * from "./reports";
export * from "./coding-detail";

export type DalExecutor = Executor;

export function assertValidScope(scope: Scope): void {
  if (!scope || typeof scope !== "object") {
    throw new ForbiddenError("A valid authorization Scope is required.", "role_forbidden");
  }
  assertCampusScope(scope.campusIds);
}

export type DalStudentListParams = Omit<StudentListParams, "campusIds">;

/** Count students within `scope`. */
export async function countStudents(
  scope: Scope,
  params: Omit<DalStudentListParams, "limit" | "offset"> = {},
  db: Executor = getDb(),
): Promise<number> {
  assertValidScope(scope);
  return countCampusStudents(db, {
    campusIds: scope.campusIds,
    ...params,
  });
}

/**
 * Load one student by ID inside `scope`. Throws {@link NotFoundError} (404) when the record does
 * not exist or belongs to another campus (DS-1).
 */
export async function getStudentById(scope: Scope, id: string, db: Executor = getDb()) {
  return auditedRead(scope, id, db, async () => {
    assertValidScope(scope);
    const [row, hqAudiences] = await Promise.all([
      getCampusStudent(db, { campusIds: scope.campusIds, id }),
      getSetting(db, "privacy.fieldAudience"),
    ]);
    if (!row) {
      throw new NotFoundError("Student not found.");
    }
    return project(row, "student", scope.audience, { hqAudiences });
  });
}

/** List batches inside `scope`. */
export async function listBatches(scope: Scope, db: Executor = getDb()) {
  assertValidScope(scope);
  return listCampusBatches(db, { campusIds: scope.campusIds });
}

/** List sections inside `scope` (optionally filtered to one batch). */
export async function listSections(
  scope: Scope,
  params: { batchId?: string } = {},
  db: Executor = getDb(),
) {
  assertValidScope(scope);
  return listCampusSections(db, { campusIds: scope.campusIds, ...params });
}

/**
 * Load an active campus by slug for public or scoped rendering, projected through `scope.audience`.
 * Returns `null` when not found or inactive.
 */
export async function getPublicCampusBySlug(scope: Scope, slug: string, db: Executor = getDb()) {
  assertValidScope(scope);
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;

  const [row] = await db
    .select()
    .from(schema.campus)
    .where(and(eq(schema.campus.slug, normalized), eq(schema.campus.status, "active")))
    .limit(1);

  if (!row) return null;
  if (scope.campusIds !== "all" && !scope.campusIds.includes(row.id)) {
    return null;
  }
  return project(row, "campus", scope.audience);
}

/** List all active campuses projected for `scope.audience` (e.g. `anonymous` public fields). */
export async function listActivePublicCampuses(scope: Scope, db: Executor = getDb()) {
  assertValidScope(scope);
  const rows = await db
    .select()
    .from(schema.campus)
    .where(eq(schema.campus.status, "active"))
    .orderBy(asc(schema.campus.name));

  const scopedRows =
    scope.campusIds === "all" ? rows : rows.filter((row) => scope.campusIds.includes(row.id));

  return scopedRows.map((row) => project(row, "campus", scope.audience));
}

export interface OwnMemberContext {
  readonly campusLabel: string;
  readonly batchLabel: string | null;
}

/**
 * The signed-in student's own campus and active batch labels for the member home (Prompt 6.4).
 * Everything is derived from `scope.ownStudentId`; no caller-supplied ids are trusted.
 */
export async function getOwnMemberContext(
  scope: Scope,
  db: Executor = getDb(),
): Promise<OwnMemberContext> {
  assertValidScope(scope);
  if (!scope.ownStudentId) throw new NotFoundError("Student not found.");

  const [row] = await db
    .select({ name: schema.campus.name, displayLabel: schema.campus.displayLabel })
    .from(schema.student)
    .innerJoin(schema.campus, eq(schema.campus.id, schema.student.campusId))
    .where(eq(schema.student.id, scope.ownStudentId))
    .limit(1);
  if (!row) throw new NotFoundError("Student not found.");

  const [enrolled] = await db
    .select({ label: schema.batch.label })
    .from(schema.enrolment)
    .innerJoin(schema.batch, eq(schema.batch.id, schema.enrolment.batchId))
    .where(
      and(eq(schema.enrolment.studentId, scope.ownStudentId), eq(schema.enrolment.isActive, true)),
    )
    .limit(1);

  return { campusLabel: row.displayLabel ?? row.name, batchLabel: enrolled?.label ?? null };
}

// Phase 7: HQ structure, admin management and global settings (Super Admin scope only).
export * from "./hq-structure";
export * from "./hq-admins";
export * from "./hq-settings";
// Phase 8: Student roster management (Campus Admin + Super Admin scope).
export * from "./students";
export * from "./student-management";
export * from "./external-accounts";
export * from "./onboarding";
export * from "./profile-visibility";
export * from "./directory";
export * from "./member-profile";
export { mapConstraintErrors, pgErrorInfo, RuleViolationError, type PgErrorInfo } from "./rules";
