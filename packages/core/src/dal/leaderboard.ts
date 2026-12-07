import { eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";

import { assertCampusScope, getDb, schema, type Executor } from "@campus-msot/db";

import { ForbiddenError, project, type EntityKey, type Scope } from "../authz";
import { defineList, type SearchParamsInput } from "../list";
import {
  getHqFieldAudiences,
  getMemberFieldOverrides,
  memberFieldVisible,
} from "./profile-visibility";

export const PROGRAMMING_PLATFORMS = ["leetcode", "codeforces", "codechef"] as const;
export type ProgrammingPlatform = (typeof PROGRAMMING_PLATFORMS)[number];

export const PROGRAMMING_SORT_KEYS = [
  "problemPoints",
  "contestRating",
  "solvedTotal",
  "solvedHard",
  "rating",
  "maxRating",
  "stars",
  "contestsCount",
] as const;
export type ProgrammingSortKey = (typeof PROGRAMMING_SORT_KEYS)[number];

export const PROGRAMMING_FILTERS = {
  name: z.string().trim().max(100),
  section: z.uuid(),
  linked: z.enum(["all", "only"]),
  excludeStale: z.stringbool(),
  minRating: z.coerce.number().int().min(0).max(100_000),
  minSolved: z.coerce.number().int().min(0).max(10_000_000),
  badge: z.string().trim().max(100),
  rankTitle: z.string().trim().max(100),
  stars: z.coerce.number().int().min(0).max(7),
  /** Member view: every campus (default) or only the viewer's own campus ("top in campus"). */
  view: z.enum(["all", "campus"]),
} as const;

export const PROGRAMMING_LIST = defineList({
  sortKeys: PROGRAMMING_SORT_KEYS,
  defaultSort: { key: "problemPoints", dir: "desc" },
  defaultPageSize: 50,
  pageSizeOptions: [50],
  filters: PROGRAMMING_FILTERS,
});

export type ProgrammingListQuery = ReturnType<typeof PROGRAMMING_LIST.defaults>;

export const RANKING_FILTERS = {
  ...PROGRAMMING_FILTERS,
  campusId: z.uuid(),
  batchId: z.uuid(),
} as const;

export const RANKINGS_LIST = defineList({
  sortKeys: PROGRAMMING_SORT_KEYS,
  defaultSort: { key: "problemPoints", dir: "desc" },
  defaultPageSize: 50,
  pageSizeOptions: [50],
  filters: RANKING_FILTERS,
});

export type RankingsListQuery = ReturnType<typeof RANKINGS_LIST.defaults>;

const PLATFORM_SORTS: Readonly<Record<ProgrammingPlatform, readonly ProgrammingSortKey[]>> = {
  leetcode: ["problemPoints", "contestRating", "solvedTotal", "solvedHard"],
  codeforces: ["rating", "maxRating", "solvedTotal", "contestsCount"],
  codechef: ["rating", "maxRating", "stars", "solvedTotal"],
};

const DEFAULT_SORT: Readonly<Record<ProgrammingPlatform, ProgrammingSortKey>> = {
  leetcode: "problemPoints",
  codeforces: "rating",
  codechef: "rating",
};

export function programmingQuery(
  platform: ProgrammingPlatform,
  params: SearchParamsInput,
): ProgrammingListQuery {
  const parsed = PROGRAMMING_LIST.fromSearchParams(params);
  const sort = PLATFORM_SORTS[platform].includes(parsed.sort.key)
    ? parsed.sort.key
    : DEFAULT_SORT[platform];
  return { ...parsed, pageSize: 50, sort: { key: sort, dir: "desc" } };
}

export function rankingsQuery(
  platform: ProgrammingPlatform,
  params: SearchParamsInput,
): RankingsListQuery {
  const parsed = RANKINGS_LIST.fromSearchParams(params);
  const sort = PLATFORM_SORTS[platform].includes(parsed.sort.key)
    ? parsed.sort.key
    : DEFAULT_SORT[platform];
  return { ...parsed, pageSize: 50, sort: { key: sort, dir: "desc" } };
}

export interface LeaderboardSectionOption {
  readonly id: string;
  readonly label: string;
}

export interface ProgrammingLeaderboardRow {
  readonly studentId: string;
  readonly profileSlug: string | null;
  readonly name: string;
  readonly campusId: string;
  readonly campusName: string;
  readonly batchId: string;
  readonly batchLabel: string;
  readonly sectionId: string | null;
  readonly sectionLabel: string | null;
  readonly accountId: string | null;
  readonly handle: string | null;
  readonly profileUrl: string | null;
  readonly state:
    | "not_linked"
    | "pending_first_sync"
    | "ok"
    | "stale"
    | "fetch_failed"
    | "not_found"
    | "private"
    | "not_available"
    | "manual_pending"
    | "manual_verified";
  readonly failureReason: string | null;
  readonly lastSuccessAt: Date | null;
  readonly rating: number | null;
  readonly maxRating: number | null;
  readonly rankTitle: string | null;
  readonly lastContestDelta: number | null;
  readonly stars: number | null;
  readonly solvedTotal: number | null;
  readonly solvedEasy: number | null;
  readonly solvedMedium: number | null;
  readonly solvedHard: number | null;
  readonly contestsCount: number | null;
  readonly globalRank: number | null;
  readonly streakCurrent: number | null;
  readonly problemPoints: number | null;
  readonly asOf: Date | null;
  readonly rank: number | null;
  readonly own: boolean;
}

export interface ProgrammingLeaderboard {
  readonly platform: ProgrammingPlatform;
  readonly query: ProgrammingListQuery;
  readonly rows: readonly ProgrammingLeaderboardRow[];
  readonly ownRow: ProgrammingLeaderboardRow;
  readonly scopeCount: number;
  readonly filteredCount: number;
  readonly latestAt: Date | null;
  readonly sections: readonly LeaderboardSectionOption[];
  readonly scopeKind: "cohort" | "campus" | "all";
}

export interface AdministrativeLeaderboard {
  readonly platform: ProgrammingPlatform;
  readonly query: RankingsListQuery;
  readonly rows: readonly ProgrammingLeaderboardRow[];
  readonly scopeCount: number;
  readonly filteredCount: number;
  readonly latestAt: Date | null;
  readonly sections: readonly LeaderboardSectionOption[];
  readonly scopeKind: "campus" | "all";
}

interface SqlRow
  extends
    Record<string, unknown>,
    Omit<ProgrammingLeaderboardRow, "state" | "own" | "lastSuccessAt" | "asOf"> {
  readonly state: ProgrammingLeaderboardRow["state"];
  readonly lastSuccessAt: Date | string | null;
  readonly asOf: Date | string | null;
  readonly scopeCount: number;
  readonly filteredCount: number;
  readonly latestAt: Date | string | null;
  readonly own: boolean;
  readonly sections: unknown;
}

const SORT_SQL: Readonly<Record<ProgrammingSortKey, SQL>> = {
  problemPoints: sql.raw("problem_points"),
  contestRating: sql.raw("rating"),
  solvedTotal: sql.raw("solved_total"),
  solvedHard: sql.raw("solved_hard"),
  rating: sql.raw("rating"),
  maxRating: sql.raw("max_rating"),
  stars: sql.raw("stars"),
  contestsCount: sql.raw("contests_count"),
};

function secondarySort(platform: ProgrammingPlatform, primary: ProgrammingSortKey): SQL {
  const defaultSecondary = platform === "leetcode" ? "rating" : "max_rating";
  const fallback =
    platform === "leetcode" ? "problem_points" : platform === "codeforces" ? "rating" : "rating";
  return sql.raw(
    primary === "contestRating" || primary === "maxRating" ? fallback : defaultSecondary,
  );
}

function list(values: readonly string[]): SQL {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );
}

function parseSections(value: unknown): LeaderboardSectionOption[] {
  return z.array(z.strictObject({ id: z.uuid(), label: z.string() })).parse(value ?? []);
}

function parseTimestamp(value: Date | string | null): Date | null {
  if (value === null) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new Error("Leaderboard query returned an invalid date");
  return parsed;
}

interface LeaderboardRunOptions {
  readonly memberPin: boolean;
  readonly paginate: boolean;
}

interface LeaderboardRunResult {
  readonly query: RankingsListQuery;
  readonly rows: readonly ProgrammingLeaderboardRow[];
  readonly ownRow: ProgrammingLeaderboardRow | null;
  readonly scopeCount: number;
  readonly filteredCount: number;
  readonly latestAt: Date | null;
  readonly sections: readonly LeaderboardSectionOption[];
}

/** Shared scoped, indexed PostgreSQL query for member, administrator and export leaderboards. */
async function runLeaderboard(
  scope: Scope,
  platform: ProgrammingPlatform,
  query: RankingsListQuery,
  options: LeaderboardRunOptions,
  db: Executor,
): Promise<LeaderboardRunResult> {
  const ownStudentId = options.memberPin ? scope.ownStudentId : undefined;
  if (options.memberPin && !ownStudentId)
    throw new ForbiddenError("Student leaderboard scope is required.");
  const primary = SORT_SQL[query.sort.key];
  const secondary = secondarySort(platform, query.sort.key);
  const scopeConditions: SQL[] = [sql`s.status = 'active'`, sql`e.is_active = true`];
  if (scope.campusIds !== "all")
    scopeConditions.push(sql`s.campus_id IN (${list(scope.campusIds)})`);
  if (scope.batchIds) scopeConditions.push(sql`e.batch_id IN (${list(scope.batchIds)})`);
  if (query.filters.campusId) {
    if (scope.campusIds !== "all" && !scope.campusIds.includes(query.filters.campusId))
      throw new ForbiddenError("Campus scope mismatch.", "campus_scope_mismatch");
    scopeConditions.push(sql`s.campus_id = ${query.filters.campusId}`);
  }
  if (query.filters.batchId) scopeConditions.push(sql`e.batch_id = ${query.filters.batchId}`);
  const hqAudiences = scope.audience === "members" ? await getHqFieldAudiences(db) : {};
  const guardFilter = (entity: EntityKey, key: string, predicate: SQL): SQL =>
    scope.audience === "members"
      ? sql`(${memberFieldVisible(entity, key, hqAudiences, sql`"studentId"`)} AND ${predicate})`
      : predicate;
  const visibleMetric = (key: string, column: string): SQL => {
    const value = sql`m.${sql.identifier(column)}`;
    return scope.audience === "members"
      ? sql`CASE WHEN ${memberFieldVisible("coding_metrics_current", key, hqAudiences, sql`s.id`)} THEN ${value} ELSE NULL END`
      : value;
  };
  const metricColumns = sql.join(
    (
      [
        ["rating", "rating", "rating"],
        ["maxRating", "max_rating", "maxRating"],
        ["rankTitle", "rank_title", "rankTitle"],
        ["lastContestDelta", "last_contest_delta", "lastContestDelta"],
        ["stars", "stars", "stars"],
        ["solvedTotal", "solved_total", "solvedTotal"],
        ["solvedEasy", "solved_easy", "solvedEasy"],
        ["solvedMedium", "solved_medium", "solvedMedium"],
        ["solvedHard", "solved_hard", "solvedHard"],
        ["contestsCount", "contests_count", "contestsCount"],
        ["globalRank", "global_rank", "globalRank"],
        ["streakCurrent", "streak_current", "streakCurrent"],
        ["problemPoints", "problem_points", "problemPoints"],
        ["asOf", "as_of", "asOf"],
        ["problemPoints", "problem_points", "problem_points"],
        ["solvedTotal", "solved_total", "solved_total"],
        ["solvedHard", "solved_hard", "solved_hard"],
        ["maxRating", "max_rating", "max_rating"],
        ["contestsCount", "contests_count", "contests_count"],
      ] as const
    ).map(([key, column, alias]) => sql`${visibleMetric(key, column)} AS ${sql.identifier(alias)}`),
    sql`, `,
  );
  const filters: SQL[] = [];
  if (query.filters.name)
    filters.push(
      guardFilter("student", "fullName", sql`"name" ILIKE ${`%${query.filters.name}%`}`),
    );
  if (query.filters.section)
    filters.push(
      guardFilter("enrolment", "sectionId", sql`"sectionId" = ${query.filters.section}`),
    );
  if (query.filters.linked === "only")
    filters.push(guardFilter("external_account", "platform", sql`"accountId" IS NOT NULL`));
  if (query.filters.excludeStale)
    filters.push(guardFilter("platform_sync_state", "status", sql`data_state <> 'stale'`));
  if (query.filters.minRating !== undefined)
    filters.push(sql`rating >= ${query.filters.minRating}`);
  if (query.filters.minSolved !== undefined)
    filters.push(sql`solved_total >= ${query.filters.minSolved}`);
  if (query.filters.badge) filters.push(sql`lower("rankTitle") = lower(${query.filters.badge})`);
  if (query.filters.rankTitle)
    filters.push(sql`lower("rankTitle") = lower(${query.filters.rankTitle})`);
  if (query.filters.stars !== undefined) filters.push(sql`stars = ${query.filters.stars}`);
  const filterSql = filters.length ? sql`WHERE ${sql.join(filters, sql` AND `)}` : sql``;
  const offset = (query.page - 1) * query.pageSize;
  const pageSql = options.paginate ? sql`LIMIT ${query.pageSize} OFFSET ${offset}` : sql``;
  const result = await db.execute<SqlRow>(sql`
    WITH scoped AS (
      SELECT
        s.id AS "studentId", sp.profile_slug AS "profileSlug", s.full_name AS "name", s.campus_id AS "campusId",
        c.name AS "campusName", e.batch_id AS "batchId", b.label AS "batchLabel",
        e.section_id AS "sectionId", sec.code AS "sectionLabel",
        a.id AS "accountId", a.handle, a.profile_url AS "profileUrl",
        CASE WHEN a.id IS NULL THEN 'not_linked'
             WHEN ps.external_account_id IS NULL THEN 'pending_first_sync'
             ELSE ps.status::text END AS data_state,
        ps.failure_reason AS "failureReason", ps.last_success_at AS "lastSuccessAt",
        ${metricColumns},
        count(*) OVER ()::int AS "scopeCount",
        max(${visibleMetric("asOf", "as_of")}) OVER () AS "latestAt"
      FROM student s
      JOIN enrolment e ON e.student_id = s.id
      JOIN campus c ON c.id = s.campus_id
      JOIN batch b ON b.id = e.batch_id
      LEFT JOIN student_profile sp ON sp.student_id = s.id
      LEFT JOIN section sec ON sec.id = e.section_id
      LEFT JOIN external_account a
        ON a.student_id = s.id AND a.platform = ${platform} AND a.active = true
      LEFT JOIN platform_sync_state ps ON ps.external_account_id = a.id
      LEFT JOIN coding_metrics_current m ON m.student_id = s.id AND m.platform = ${platform}
      WHERE ${sql.join(scopeConditions, sql` AND `)}
    ), ranked AS (
      SELECT scoped.*,
        CASE WHEN ${primary} IS NULL THEN NULL
             ELSE rank() OVER (ORDER BY ${primary} DESC NULLS LAST, ${secondary} DESC NULLS LAST)::int
        END AS rank
      FROM scoped
    ), filtered AS (
      SELECT * FROM ranked ${filterSql}
    ), filtered_meta AS (
      SELECT count(*) FILTER (
        WHERE ${!options.memberPin} OR "studentId" <> ${ownStudentId ?? null}
      )::int AS count FROM filtered
    ), section_options AS (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label) ORDER BY label), '[]'::jsonb) AS sections
      FROM (SELECT DISTINCT "sectionId" AS id, "sectionLabel" AS label FROM scoped
            WHERE "sectionId" IS NOT NULL AND "sectionLabel" IS NOT NULL
              AND ${guardFilter("enrolment", "sectionId", guardFilter("section", "code", sql`true`))}) available_sections
    ), page_rows AS (
      SELECT * FROM filtered
      WHERE ${!options.memberPin} OR "studentId" <> ${ownStudentId ?? null}
      ORDER BY ${primary} DESC NULLS LAST, ${secondary} DESC NULLS LAST,
               ("accountId" IS NULL), "studentId"
      ${pageSql}
    ), own_row AS (
      SELECT * FROM ranked
      WHERE ${options.memberPin} AND "studentId" = ${ownStudentId ?? null}
    )
    SELECT page_rows.*, page_rows.data_state AS state, false AS own,
           filtered_meta.count AS "filteredCount", section_options.sections
    FROM page_rows CROSS JOIN filtered_meta CROSS JOIN section_options
    UNION ALL
    SELECT own_row.*, own_row.data_state AS state, true AS own,
           filtered_meta.count AS "filteredCount", section_options.sections
    FROM own_row CROSS JOIN filtered_meta CROSS JOIN section_options
  `);
  const ownSqlRow = result.rows.find((row) => row.own);
  if (options.memberPin && !ownSqlRow)
    throw new ForbiddenError("Active student enrolment is required.");
  const rows = result.rows.filter((row) => !row.own);
  const memberVisibility =
    scope.audience === "members"
      ? await getMemberFieldOverrides(
          result.rows.map((row) => row.studentId),
          db,
        )
      : null;
  const mapRow = (row: SqlRow): ProgrammingLeaderboardRow => {
    const raw: ProgrammingLeaderboardRow = {
      studentId: row.studentId,
      profileSlug: row.profileSlug ?? null,
      name: row.name,
      campusId: row.campusId,
      campusName: row.campusName,
      batchId: row.batchId,
      batchLabel: row.batchLabel,
      sectionId: row.sectionId,
      sectionLabel: row.sectionLabel,
      accountId: row.accountId,
      handle: row.handle,
      profileUrl: row.profileUrl,
      state: row.state,
      failureReason: row.failureReason,
      lastSuccessAt: parseTimestamp(row.lastSuccessAt),
      rating: row.rating,
      maxRating: row.maxRating,
      rankTitle: row.rankTitle,
      lastContestDelta: row.lastContestDelta,
      stars: row.stars,
      solvedTotal: row.solvedTotal,
      solvedEasy: row.solvedEasy,
      solvedMedium: row.solvedMedium,
      solvedHard: row.solvedHard,
      contestsCount: row.contestsCount,
      globalRank: row.globalRank,
      streakCurrent: row.streakCurrent,
      problemPoints: row.problemPoints,
      asOf: parseTimestamp(row.asOf),
      rank: row.rank,
      own: row.own,
    };
    if (!memberVisibility) return raw;
    const visibility = memberVisibility.get(row.studentId);
    const student = project(
      { id: raw.studentId, fullName: raw.name, campusId: raw.campusId },
      "student",
      "members",
      visibility,
    );
    const profile = project(
      { profileSlug: raw.profileSlug },
      "student_profile",
      "members",
      visibility,
    );
    const campus = project({ name: raw.campusName }, "campus", "members", visibility);
    const enrolment = project(
      { batchId: raw.batchId, sectionId: raw.sectionId },
      "enrolment",
      "members",
      visibility,
    );
    const batch = project({ label: raw.batchLabel }, "batch", "members", visibility);
    const section = project({ code: raw.sectionLabel }, "section", "members", visibility);
    const account = project(
      { id: raw.accountId, handle: raw.handle, profileUrl: raw.profileUrl },
      "external_account",
      "members",
      visibility,
    );
    const sync = project(
      { status: raw.state, failureReason: raw.failureReason, lastSuccessAt: raw.lastSuccessAt },
      "platform_sync_state",
      "members",
      visibility,
    );
    const metrics = project(
      {
        rating: raw.rating,
        maxRating: raw.maxRating,
        rankTitle: raw.rankTitle,
        lastContestDelta: raw.lastContestDelta,
        stars: raw.stars,
        solvedTotal: raw.solvedTotal,
        solvedEasy: raw.solvedEasy,
        solvedMedium: raw.solvedMedium,
        solvedHard: raw.solvedHard,
        contestsCount: raw.contestsCount,
        globalRank: raw.globalRank,
        streakCurrent: raw.streakCurrent,
        problemPoints: raw.problemPoints,
        asOf: raw.asOf,
      },
      "coding_metrics_current",
      "members",
      visibility,
    );
    const rankMetric = query.sort.key === "contestRating" ? "rating" : query.sort.key;
    return {
      ...raw,
      studentId: student.id ?? "",
      name: student.fullName ?? "Student",
      profileSlug: profile.profileSlug ?? null,
      campusId: student.campusId ?? "",
      campusName: student.campusId ? (campus.name ?? "") : "",
      batchId: enrolment.batchId ?? "",
      batchLabel: enrolment.batchId ? (batch.label ?? "") : "",
      sectionId: enrolment.sectionId ?? null,
      sectionLabel: enrolment.sectionId ? (section.code ?? null) : null,
      accountId: account.id ?? null,
      handle: account.handle ?? null,
      profileUrl: account.profileUrl ?? null,
      state: sync.status ?? "not_available",
      failureReason: sync.failureReason ?? null,
      lastSuccessAt: sync.lastSuccessAt ?? null,
      rating: metrics.rating ?? null,
      maxRating: metrics.maxRating ?? null,
      rankTitle: metrics.rankTitle ?? null,
      lastContestDelta: metrics.lastContestDelta ?? null,
      stars: metrics.stars ?? null,
      solvedTotal: metrics.solvedTotal ?? null,
      solvedEasy: metrics.solvedEasy ?? null,
      solvedMedium: metrics.solvedMedium ?? null,
      solvedHard: metrics.solvedHard ?? null,
      contestsCount: metrics.contestsCount ?? null,
      globalRank: metrics.globalRank ?? null,
      streakCurrent: metrics.streakCurrent ?? null,
      problemPoints: metrics.problemPoints ?? null,
      asOf: metrics.asOf ?? null,
      rank: metrics[rankMetric] === undefined ? null : raw.rank,
    };
  };
  const metadataRow = ownSqlRow ?? rows[0];
  return {
    query,
    rows: rows.map(mapRow),
    ownRow: ownSqlRow ? mapRow(ownSqlRow) : null,
    scopeCount: metadataRow?.scopeCount ?? 0,
    filteredCount: metadataRow?.filteredCount ?? 0,
    latestAt: parseTimestamp(metadataRow?.latestAt ?? null),
    sections: parseSections(metadataRow?.sections),
  };
}

/** Member leaderboard with the student's own row pinned above the 50-row page. */
export async function leaderboard(
  scope: Scope,
  platform: ProgrammingPlatform,
  rawQuery: ProgrammingListQuery,
  db: Executor = getDb(),
): Promise<ProgrammingLeaderboard> {
  assertCampusScope(scope.campusIds);
  if (scope.audience !== "members")
    throw new ForbiddenError("Student leaderboard scope is required.");
  const parsed = rankingsQuery(platform, PROGRAMMING_LIST.toSearchParams(rawQuery));
  let query = parsed;
  if (parsed.filters.view === "campus" && scope.ownStudentId) {
    const [own] = await db
      .select({ campusId: schema.student.campusId })
      .from(schema.student)
      .where(eq(schema.student.id, scope.ownStudentId));
    if (own) query = { ...parsed, filters: { ...parsed.filters, campusId: own.campusId } };
  }
  const result = await runLeaderboard(
    scope,
    platform,
    query,
    { memberPin: true, paginate: true },
    db,
  );
  if (!result.ownRow) throw new ForbiddenError("Active student enrolment is required.");
  return {
    platform,
    query,
    rows: result.rows,
    ownRow: result.ownRow,
    scopeCount: result.scopeCount,
    filteredCount: result.filteredCount,
    latestAt: result.latestAt,
    sections: result.sections,
    scopeKind: scope.batchIds
      ? "cohort"
      : scope.campusIds === "all" && !query.filters.campusId
        ? "all"
        : "campus",
  };
}

function assertAdministrativeAudience(scope: Scope): void {
  if (!["campus_admin_student", "campus_admin_staff", "super_admin"].includes(scope.audience))
    throw new ForbiddenError("Administrator leaderboard scope is required.");
}

/** Campus/HQ paginated ranking view over the same query used by the member leaderboard. */
export async function administrativeLeaderboard(
  scope: Scope,
  platform: ProgrammingPlatform,
  rawQuery: RankingsListQuery,
  db: Executor = getDb(),
): Promise<AdministrativeLeaderboard> {
  assertCampusScope(scope.campusIds);
  assertAdministrativeAudience(scope);
  const query = rankingsQuery(platform, RANKINGS_LIST.toSearchParams(rawQuery));
  const result = await runLeaderboard(
    scope,
    platform,
    query,
    { memberPin: false, paginate: true },
    db,
  );
  return {
    platform,
    query,
    rows: result.rows,
    scopeCount: result.scopeCount,
    filteredCount: result.filteredCount,
    latestAt: result.latestAt,
    sections: result.sections,
    scopeKind: scope.campusIds === "all" ? "all" : "campus",
  };
}

/** Full filtered ranking set for CSV exports; pagination parameters are deliberately ignored. */
export async function listRankingRows(
  scope: Scope,
  platform: ProgrammingPlatform,
  rawQuery: RankingsListQuery,
  db: Executor = getDb(),
): Promise<readonly ProgrammingLeaderboardRow[]> {
  assertCampusScope(scope.campusIds);
  assertAdministrativeAudience(scope);
  const query = rankingsQuery(platform, RANKINGS_LIST.toSearchParams(rawQuery));
  const result = await runLeaderboard(
    scope,
    platform,
    query,
    { memberPin: false, paginate: false },
    db,
  );
  return result.rows;
}
