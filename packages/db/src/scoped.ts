/**
 * INTERNAL campus-scoped query helpers for campus-owned tables (plan.md §9.1 "the DAL always
 * filters on campus_id"). Every helper REQUIRES an explicit `campusIds` filter and refuses to run
 * without one: no default, no "missing means all". Phase 5 builds `campusIds` from the viewer's
 * branded `Scope` (DS-1) and wraps these helpers; app code must not call them directly.
 */
import { and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";

import { batch, section, student, type studentStatus } from "./schema";

import type { Executor } from "./client";
import type { PgColumn } from "drizzle-orm/pg-core";

/** A non-empty list of campus ids, or the explicit literal `"all"` (Super Admin, DS-5). */
export type CampusScope = "all" | readonly [string, ...string[]];

export class MissingCampusScopeError extends Error {
  override name = "MissingCampusScopeError";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Throws {@link MissingCampusScopeError} unless `value` is `"all"` or a non-empty uuid list. */
export function assertCampusScope(value: unknown): asserts value is CampusScope {
  if (value === "all") return;
  if (!Array.isArray(value) || value.length === 0) {
    throw new MissingCampusScopeError(
      'campusIds is required: pass a non-empty list of campus ids, or "all" explicitly',
    );
  }
  for (const id of value) {
    if (typeof id !== "string" || !UUID.test(id)) {
      throw new MissingCampusScopeError("campusIds must contain campus uuids only");
    }
  }
}

/** SQL condition for a `campus_id` column; `undefined` for `"all"`. Validates the scope. */
export function campusCondition(column: PgColumn, campusIds: CampusScope): SQL | undefined {
  assertCampusScope(campusIds);
  return campusIds === "all" ? undefined : inArray(column, [...campusIds]);
}

function scopeOf(params: unknown): CampusScope {
  const campusIds = (params as { campusIds?: unknown } | undefined)?.campusIds;
  assertCampusScope(campusIds);
  return campusIds;
}

export const MAX_PAGE_SIZE = 500;

function page(limit: number | undefined, offset: number | undefined) {
  const l = limit ?? 50;
  const o = offset ?? 0;
  if (!Number.isInteger(l) || l < 1 || l > MAX_PAGE_SIZE) {
    throw new RangeError(`limit must be an integer between 1 and ${MAX_PAGE_SIZE}`);
  }
  if (!Number.isInteger(o) || o < 0) throw new RangeError("offset must be a non-negative integer");
  return { limit: l, offset: o };
}

type StudentStatus = (typeof studentStatus.enumValues)[number];

export interface StudentListParams {
  campusIds: CampusScope;
  status?: readonly StudentStatus[];
  limit?: number;
  offset?: number;
}

/** Students of the given campuses, ordered by campus then roll number. */
export function listCampusStudents(db: Executor, params: StudentListParams) {
  const campusIds = scopeOf(params);
  const { limit, offset } = page(params.limit, params.offset);
  return db
    .select()
    .from(student)
    .where(
      and(
        campusCondition(student.campusId, campusIds),
        params.status?.length ? inArray(student.status, [...params.status]) : undefined,
      ),
    )
    .orderBy(asc(student.campusId), asc(student.rollNo))
    .limit(limit)
    .offset(offset);
}

export async function countCampusStudents(
  db: Executor,
  params: Omit<StudentListParams, "limit" | "offset">,
): Promise<number> {
  const campusIds = scopeOf(params);
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(student)
    .where(
      and(
        campusCondition(student.campusId, campusIds),
        params.status?.length ? inArray(student.status, [...params.status]) : undefined,
      ),
    );
  return rows[0]?.n ?? 0;
}

/** One student by id, only if it belongs to one of the campuses (otherwise `undefined`). */
export async function getCampusStudent(
  db: Executor,
  params: { campusIds: CampusScope; id: string },
) {
  const campusIds = scopeOf(params);
  const rows = await db
    .select()
    .from(student)
    .where(and(eq(student.id, params.id), campusCondition(student.campusId, campusIds)))
    .limit(1);
  return rows[0];
}

/** Batches of the given campuses. */
export function listCampusBatches(db: Executor, params: { campusIds: CampusScope }) {
  const campusIds = scopeOf(params);
  return db
    .select()
    .from(batch)
    .where(campusCondition(batch.campusId, campusIds))
    .orderBy(asc(batch.campusId), asc(batch.startYear));
}

/** Sections of the given campuses (scoped through their batch). */
export function listCampusSections(
  db: Executor,
  params: { campusIds: CampusScope; batchId?: string },
) {
  const campusIds = scopeOf(params);
  return db
    .select({
      id: section.id,
      batchId: section.batchId,
      code: section.code,
      campusId: batch.campusId,
    })
    .from(section)
    .innerJoin(batch, eq(batch.id, section.batchId))
    .where(
      and(
        campusCondition(batch.campusId, campusIds),
        params.batchId ? eq(section.batchId, params.batchId) : undefined,
      ),
    )
    .orderBy(asc(section.batchId), asc(section.code));
}
