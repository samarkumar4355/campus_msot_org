/**
 * Scoped student roster list queries and filter metadata (Prompt 8.2; plan.md §11.11, §4.6 DS-1/DS-4).
 * Every read enforces `Scope` (`campus_admin_*` or `super_admin`), computes `profileCompletion` in
 * SQL over the existing PROF-01 fields, excludes deactivated/graduated/transferred rows by default
 * (DS-4), and projects student columns through `project(..., "student", scope.audience)`.
 */
import { and, asc, desc, eq, ilike, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import { ForbiddenError, project, type FieldOverrides, type Scope } from "../authz";
import {
  DEFAULT_ACTIVE_STUDENT_STATUSES,
  listOffset,
  MAX_PAGE_SIZE,
  STUDENT_LIST_DEFINITION,
  type StudentListFilters,
  type StudentListQuery,
  type StudentListSortKey,
  type StudentListStatus,
} from "../list";
import { assertValidScope } from "./index";
import { followupPredicate } from "./overview-predicates";
import { getHqFieldAudiences } from "./profile-visibility";

const {
  academicSession,
  batch,
  batchSessionYear,
  campus,
  enrolment,
  externalAccount,
  section,
  student,
  studentProfile,
} = schema;

export interface StudentListRow {
  readonly id: string;
  readonly campusId: string;
  readonly campusLabel: string;
  readonly campusSlug: string;
  readonly rollNo: string;
  readonly fullName: string;
  readonly officialEmail: string;
  readonly phone?: string | null;
  readonly status: StudentListStatus;
  readonly activatedAt?: Date | null;
  readonly userId?: string | null;
  readonly deactivatedAt?: Date | null;
  readonly deactivationReason?: string | null;
  readonly createdAt?: Date;
  readonly updatedAt?: Date;
  readonly batchId: string | null;
  readonly batchLabel: string | null;
  readonly yearOfStudy: number | null;
  readonly sectionId: string | null;
  readonly sectionCode: string | null;
  readonly track?: string | null;
  readonly profileCompletion: number;
}

export interface StudentListPageResult {
  readonly rows: readonly StudentListRow[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

export interface StudentFilterBatchOption {
  readonly id: string;
  readonly campusId: string;
  readonly label: string;
  readonly startYear: number;
}

export interface StudentFilterOptions {
  readonly batches: readonly StudentFilterBatchOption[];
  readonly years: readonly number[];
  readonly sections: readonly string[];
  readonly tracks: readonly string[];
}

function assertAdminOrHqStudentScope(scope: Scope): void {
  assertValidScope(scope);
  if (
    scope.audience !== "campus_admin_staff" &&
    scope.audience !== "campus_admin_student" &&
    scope.audience !== "super_admin"
  ) {
    throw new ForbiddenError(
      "Student roster lists require Campus Admin or HQ scope.",
      "role_forbidden",
    );
  }
}

function assertRequestedCampusAllowed(scope: Scope, campusId: string | undefined): void {
  if (!campusId) return;
  if (scope.campusIds !== "all" && !scope.campusIds.includes(campusId)) {
    throw new ForbiddenError(
      "Requested campus does not match assigned campus grant.",
      "campus_scope_mismatch",
    );
  }
}

function escapeIlikePattern(raw: string): string {
  return raw.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function hasTextSql(expr: SQL): SQL {
  return sql`length(trim(coalesce(${expr}, ''))) > 0`;
}

function missingTextSql(expr: SQL): SQL {
  return sql`length(trim(coalesce(${expr}, ''))) = 0`;
}

/**
 * SQL count (0..9) of filled PROF-01 fields from the schema columns that exist before Phase 10:
 * `fullName`, `officialEmail`, `campusId`, `rollNo`, `batchId`, `githubUrl`, `linkedinUrl`,
 * `resumeUrl`, `leetcodeHandle`.
 */
function prof01FilledCountSql(): SQL<number> {
  return sql<number>`(
    (case when ${hasTextSql(sql`${student.fullName}`)} then 1 else 0 end) +
    (case when ${hasTextSql(sql`${student.officialEmail}::text`)} then 1 else 0 end) +
    (case when ${student.campusId} is not null then 1 else 0 end) +
    (case when ${hasTextSql(sql`${student.rollNo}::text`)} then 1 else 0 end) +
    (case when ${enrolment.batchId} is not null then 1 else 0 end) +
    (case when ${hasTextSql(sql`${studentProfile.githubUrl}`)} then 1 else 0 end) +
    (case when ${hasTextSql(sql`${studentProfile.linkedinUrl}`)} then 1 else 0 end) +
    (case when ${hasTextSql(sql`${studentProfile.resumeUrl}`)} then 1 else 0 end) +
    (case when ${hasTextSql(sql`${externalAccount.handle}`)} then 1 else 0 end)
  )`;
}

function prof01CompletionPercentSql(): SQL<number> {
  return sql<number>`round(${prof01FilledCountSql()} * 100.0 / 9)::int`;
}

/** Build the SQL `WHERE` clause for `listStudents` and Phase 8.4 CSV exports. */
export function buildStudentListWhere(scope: Scope, filters: StudentListFilters): SQL | undefined {
  assertAdminOrHqStudentScope(scope);
  assertRequestedCampusAllowed(scope, filters.campusId);

  const conditions: (SQL | undefined)[] = [
    campusCondition(student.campusId, scope.campusIds),
    filters.campusId ? eq(student.campusId, filters.campusId) : undefined,
    filters.status && filters.status.length > 0
      ? inArray(student.status, [...filters.status])
      : inArray(student.status, [...DEFAULT_ACTIVE_STUDENT_STATUSES]),
    filters.batch ? eq(enrolment.batchId, filters.batch) : undefined,
    filters.year !== undefined ? eq(batchSessionYear.yearOfStudy, filters.year) : undefined,
    filters.section ? eq(section.code, filters.section) : undefined,
    filters.track ? eq(studentProfile.track, filters.track) : undefined,
  ];

  if (filters.q) {
    const pattern = `%${escapeIlikePattern(filters.q)}%`;
    conditions.push(
      or(
        ilike(student.fullName, pattern),
        ilike(sql`${student.rollNo}::text`, pattern),
        ilike(sql`${student.officialEmail}::text`, pattern),
      ),
    );
  }

  if (filters.platform) {
    conditions.push(sql`EXISTS (SELECT 1 FROM external_account overview_account
      WHERE overview_account.student_id = ${student.id}
      AND overview_account.platform = ${filters.platform} AND overview_account.active
      AND length(trim(overview_account.handle)) > 0)`);
  }
  if (filters.needsFollowup !== undefined) {
    const needsFollowup = followupPredicate(scope, sql`${student.id}`);
    conditions.push(filters.needsFollowup ? needsFollowup : sql`NOT ${needsFollowup}`);
  }

  if (filters.completion) {
    const filled = prof01FilledCountSql();
    switch (filters.completion) {
      case "complete":
        conditions.push(sql`${filled} = 9`);
        break;
      case "incomplete":
        conditions.push(sql`${filled} < 9`);
        break;
      case "missing_github":
        conditions.push(missingTextSql(sql`${studentProfile.githubUrl}`));
        break;
      case "missing_linkedin":
        conditions.push(missingTextSql(sql`${studentProfile.linkedinUrl}`));
        break;
      case "missing_resume":
        conditions.push(missingTextSql(sql`${studentProfile.resumeUrl}`));
        break;
      case "missing_leetcode":
        conditions.push(missingTextSql(sql`${externalAccount.handle}`));
        break;
    }
  }

  return and(...conditions);
}

function buildStudentListOrderBy(sort: StudentListQuery["sort"]): SQL[] {
  const dir = sort.dir === "desc" ? desc : asc;
  const sortExpr = (key: StudentListSortKey): SQL => {
    switch (key) {
      case "rollNo":
        return dir(student.rollNo);
      case "fullName":
        return dir(student.fullName);
      case "campus":
        return dir(sql`coalesce(${campus.displayLabel}, ${campus.name})`);
      case "batch":
        return sort.dir === "desc"
          ? sql`${batch.startYear} DESC NULLS LAST`
          : sql`${batch.startYear} ASC NULLS LAST`;
      case "year":
        return sort.dir === "desc"
          ? sql`${batchSessionYear.yearOfStudy} DESC NULLS LAST`
          : sql`${batchSessionYear.yearOfStudy} ASC NULLS LAST`;
      case "section":
        return sort.dir === "desc"
          ? sql`${section.code} DESC NULLS LAST`
          : sql`${section.code} ASC NULLS LAST`;
      case "profileCompletion":
        return dir(prof01CompletionPercentSql());
      case "status":
        return dir(student.status);
    }
  };

  return [sortExpr(sort.key), asc(student.rollNo), asc(student.id)];
}

/**
 * Shared joined query base for student roster lists (and Phase 8.4 CSV exports).
 * Every join is 1:1 or 0..1 so cardinality is strictly 1 row per student.
 */
function baseStudentsFrom(db: Executor) {
  return db
    .select({
      id: student.id,
      campusId: student.campusId,
      rollNo: student.rollNo,
      fullName: student.fullName,
      officialEmail: student.officialEmail,
      phone: student.phone,
      status: student.status,
      activatedAt: student.activatedAt,
      userId: student.userId,
      deactivatedAt: student.deactivatedAt,
      deactivationReason: student.deactivationReason,
      createdAt: student.createdAt,
      updatedAt: student.updatedAt,
      campusName: campus.name,
      campusDisplayLabel: campus.displayLabel,
      campusSlug: campus.slug,
      batchId: enrolment.batchId,
      batchLabel: batch.label,
      yearOfStudy: batchSessionYear.yearOfStudy,
      sectionId: enrolment.sectionId,
      sectionCode: section.code,
      track: studentProfile.track,
      profileCompletion: prof01CompletionPercentSql(),
    })
    .from(student)
    .innerJoin(campus, eq(campus.id, student.campusId))
    .leftJoin(enrolment, and(eq(enrolment.studentId, student.id), eq(enrolment.isActive, true)))
    .leftJoin(batch, eq(batch.id, enrolment.batchId))
    .leftJoin(section, eq(section.id, enrolment.sectionId))
    .leftJoin(academicSession, eq(academicSession.isCurrent, true))
    .leftJoin(
      batchSessionYear,
      and(
        eq(batchSessionYear.batchId, batch.id),
        eq(batchSessionYear.sessionId, academicSession.id),
      ),
    )
    .leftJoin(studentProfile, eq(studentProfile.studentId, student.id))
    .leftJoin(
      externalAccount,
      and(
        eq(externalAccount.studentId, student.id),
        eq(externalAccount.platform, "leetcode"),
        eq(externalAccount.active, true),
      ),
    );
}

function baseStudentsCountFrom(db: Executor) {
  return db
    .select({ total: sql<number>`count(*)::int` })
    .from(student)
    .innerJoin(campus, eq(campus.id, student.campusId))
    .leftJoin(enrolment, and(eq(enrolment.studentId, student.id), eq(enrolment.isActive, true)))
    .leftJoin(batch, eq(batch.id, enrolment.batchId))
    .leftJoin(section, eq(section.id, enrolment.sectionId))
    .leftJoin(academicSession, eq(academicSession.isCurrent, true))
    .leftJoin(
      batchSessionYear,
      and(
        eq(batchSessionYear.batchId, batch.id),
        eq(batchSessionYear.sessionId, academicSession.id),
      ),
    )
    .leftJoin(studentProfile, eq(studentProfile.studentId, student.id))
    .leftJoin(
      externalAccount,
      and(
        eq(externalAccount.studentId, student.id),
        eq(externalAccount.platform, "leetcode"),
        eq(externalAccount.active, true),
      ),
    );
}

type RawStudentListRow = Awaited<ReturnType<typeof baseStudentsFrom>>[number];

function projectStudentListRow(
  row: RawStudentListRow,
  scope: Scope,
  overrides?: FieldOverrides,
): StudentListRow {
  const projectedStudent = project(
    {
      id: row.id,
      campusId: row.campusId,
      rollNo: row.rollNo,
      fullName: row.fullName,
      officialEmail: row.officialEmail,
      phone: row.phone,
      status: row.status,
      activatedAt: row.activatedAt,
      userId: row.userId,
      deactivatedAt: row.deactivatedAt,
      deactivationReason: row.deactivationReason,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
    "student",
    scope.audience,
    overrides,
  );
  const projectedProfile = project(
    { track: row.track },
    "student_profile",
    scope.audience,
    overrides,
  );

  return {
    ...(projectedStudent as Omit<
      StudentListRow,
      | "campusLabel"
      | "campusSlug"
      | "batchId"
      | "batchLabel"
      | "yearOfStudy"
      | "sectionId"
      | "sectionCode"
      | "profileCompletion"
    >),
    ...projectedProfile,
    campusLabel: row.campusDisplayLabel ?? row.campusName,
    campusSlug: row.campusSlug,
    batchId: row.batchId,
    batchLabel: row.batchLabel,
    yearOfStudy: row.yearOfStudy,
    sectionId: row.sectionId,
    sectionCode: row.sectionCode,
    profileCompletion: Number(row.profileCompletion ?? 0),
  };
}

/**
 * List students within `scope` using `ListQuery` filters, SQL sorting, and SQL offset pagination
 * (page size ≤ 100), projecting every row through `scope.audience` (`FIELD_REGISTRY`).
 */
export async function listStudents(
  scope: Scope,
  listQuery: StudentListQuery = STUDENT_LIST_DEFINITION.defaults(),
  db: Executor = getDb(),
): Promise<StudentListPageResult> {
  const where = buildStudentListWhere(scope, listQuery.filters);
  const pageSize = Math.min(Math.max(1, Math.trunc(listQuery.pageSize)), MAX_PAGE_SIZE);
  const page = Math.max(1, Math.trunc(listQuery.page));
  const offset = listOffset({ page, pageSize });

  const [countRow] = await baseStudentsCountFrom(db).where(where);
  const total = countRow?.total ?? 0;

  if (total === 0) {
    return { rows: [], total: 0, page: 1, pageSize };
  }

  const [rawRows, hqAudiences] = await Promise.all([
    baseStudentsFrom(db)
      .where(where)
      .orderBy(...buildStudentListOrderBy(listQuery.sort))
      .limit(pageSize)
      .offset(offset),
    getHqFieldAudiences(db),
  ]);

  return {
    rows: rawRows.map((row) => projectStudentListRow(row, scope, { hqAudiences })),
    total,
    page,
    pageSize,
  };
}

/**
 * Unpaginated student query sharing the exact `Scope`, filters, sorting, and projection of
 * {@link listStudents}, for Phase 8.4 streaming CSV exports.
 */
export async function listStudentsUnpaginated(
  scope: Scope,
  query: Pick<StudentListQuery, "filters" | "sort"> = {
    filters: {},
    sort: STUDENT_LIST_DEFINITION.defaultSort,
  },
  db: Executor = getDb(),
): Promise<StudentListRow[]> {
  const where = buildStudentListWhere(scope, query.filters);
  const [rawRows, hqAudiences] = await Promise.all([
    baseStudentsFrom(db)
      .where(where)
      .orderBy(...buildStudentListOrderBy(query.sort)),
    getHqFieldAudiences(db),
  ]);
  return rawRows.map((row) => projectStudentListRow(row, scope, { hqAudiences }));
}

/**
 * Load scoped filter dropdown options (`batches`, `years`, `sections`, `tracks`) so filter UIs
 * never leak options from campuses outside `scope`.
 */
export async function getStudentFilterOptions(
  scope: Scope,
  params: { readonly campusId?: string | null } = {},
  db: Executor = getDb(),
): Promise<StudentFilterOptions> {
  assertAdminOrHqStudentScope(scope);
  assertRequestedCampusAllowed(scope, params.campusId ?? undefined);

  const batchWhere = and(
    campusCondition(batch.campusId, scope.campusIds),
    params.campusId ? eq(batch.campusId, params.campusId) : undefined,
  );
  const studentWhere = and(
    campusCondition(student.campusId, scope.campusIds),
    params.campusId ? eq(student.campusId, params.campusId) : undefined,
  );

  const [batchRows, sectionRows, yearRows, trackRows] = await Promise.all([
    db
      .select({
        id: batch.id,
        campusId: batch.campusId,
        label: batch.label,
        startYear: batch.startYear,
      })
      .from(batch)
      .where(batchWhere)
      .orderBy(desc(batch.startYear), asc(batch.label)),
    db
      .selectDistinct({ code: section.code })
      .from(section)
      .innerJoin(batch, eq(batch.id, section.batchId))
      .where(batchWhere)
      .orderBy(asc(section.code)),
    db
      .selectDistinct({ yearOfStudy: batchSessionYear.yearOfStudy })
      .from(batchSessionYear)
      .innerJoin(academicSession, eq(academicSession.id, batchSessionYear.sessionId))
      .innerJoin(batch, eq(batch.id, batchSessionYear.batchId))
      .where(and(eq(academicSession.isCurrent, true), batchWhere))
      .orderBy(asc(batchSessionYear.yearOfStudy)),
    db
      .selectDistinct({ track: studentProfile.track })
      .from(studentProfile)
      .innerJoin(student, eq(student.id, studentProfile.studentId))
      .where(and(studentWhere, isNotNull(studentProfile.track)))
      .orderBy(asc(studentProfile.track)),
  ]);

  return {
    batches: batchRows,
    years: yearRows.map((r) => r.yearOfStudy),
    sections: sectionRows.map((r) => r.code),
    tracks: trackRows.map((r) => r.track).filter((t): t is string => Boolean(t)),
  };
}
