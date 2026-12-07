import { sql } from "drizzle-orm";

import { assertCampusScope, getDb, type Executor } from "@campus-msot/db";

import { NotFoundError, type Scope } from "../authz";

export const CODING_DETAIL_PLATFORMS = [
  "leetcode",
  "codeforces",
  "codechef",
  "gfg",
  "hackerrank",
] as const;
export type CodingDetailPlatform = (typeof CODING_DETAIL_PLATFORMS)[number];

export interface StudentCodingCard {
  readonly platform: CodingDetailPlatform;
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
  readonly rating: number | null;
  readonly maxRating: number | null;
  readonly rankTitle: string | null;
  readonly stars: number | null;
  readonly solvedTotal: number | null;
  readonly solvedEasy: number | null;
  readonly solvedMedium: number | null;
  readonly solvedHard: number | null;
  readonly contestsCount: number | null;
  readonly globalRank: number | null;
  readonly streakCurrent: number | null;
  readonly problemPoints: number | null;
  readonly source: "api" | "manual" | null;
  readonly verifiedByName: string | null;
  readonly asOf: Date | null;
}

interface SqlCodingCard extends Omit<StudentCodingCard, "asOf">, Record<string, unknown> {
  readonly asOf: Date | string | null;
}

function parseTimestamp(value: Date | string | null): Date | null {
  if (value === null) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime()))
    throw new Error("Coding detail query returned an invalid date");
  return parsed;
}

/** Administrator-scoped coding cards for one student; cross-campus IDs are indistinguishable. */
export async function getStudentCodingDetail(
  scope: Scope,
  studentId: string,
  db: Executor = getDb(),
): Promise<readonly StudentCodingCard[]> {
  assertCampusScope(scope.campusIds);
  const campusClause =
    scope.campusIds === "all"
      ? sql``
      : sql`AND s.campus_id IN (${sql.join(
          scope.campusIds.map((campusId) => sql`${campusId}`),
          sql`, `,
        )})`;
  const result = await db.execute<SqlCodingCard>(sql`
    WITH requested_student AS (
      SELECT s.id FROM student s WHERE s.id = ${studentId} ${campusClause}
    ), platforms(platform, ord) AS (
      VALUES ('leetcode'::external_platform, 1), ('codeforces'::external_platform, 2),
             ('codechef'::external_platform, 3), ('gfg'::external_platform, 4),
             ('hackerrank'::external_platform, 5)
    )
    SELECT p.platform::text AS platform,
      a.handle, a.profile_url AS "profileUrl",
      CASE WHEN a.id IS NULL THEN 'not_linked'
           WHEN ps.external_account_id IS NULL THEN 'pending_first_sync'
           ELSE ps.status::text END AS state,
      ps.failure_reason AS "failureReason",
      m.rating, m.max_rating AS "maxRating", m.rank_title AS "rankTitle", m.stars,
      m.solved_total AS "solvedTotal", m.solved_easy AS "solvedEasy",
      m.solved_medium AS "solvedMedium", m.solved_hard AS "solvedHard",
      m.contests_count AS "contestsCount", m.global_rank AS "globalRank",
      m.streak_current AS "streakCurrent", m.problem_points AS "problemPoints",
      m.source::text AS source, reviewer.name AS "verifiedByName", m.as_of AS "asOf"
    FROM requested_student s
    CROSS JOIN platforms p
    LEFT JOIN external_account a
      ON a.student_id = s.id AND a.platform = p.platform AND a.active = true
    LEFT JOIN platform_sync_state ps ON ps.external_account_id = a.id
    LEFT JOIN coding_metrics_current m ON m.student_id = s.id AND m.platform = p.platform
    LEFT JOIN "user" reviewer ON reviewer.id = m.verified_by
    ORDER BY p.ord
  `);
  if (result.rows.length === 0) throw new NotFoundError("Student not found.");
  return result.rows.map((row) => ({ ...row, asOf: parseTimestamp(row.asOf) }));
}
