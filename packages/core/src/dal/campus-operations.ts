import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";

import { getDb, type Executor } from "@campus-msot/db";

import { ForbiddenError, type Scope } from "../authz";
import { MAX_SYNC_EXPORT_ROWS } from "../exports/limits";
import { FOLLOWUP_REASON_CODES, type FollowupQuery } from "../list";
import { assertValidScope } from "./index";
import { followupReasonRows, overviewFieldVisible } from "./overview-predicates";

export function administrativeCampus(scope: Scope, column: SQL, requested?: string): SQL {
  assertValidScope(scope);
  if (!["campus_admin_staff", "campus_admin_student", "super_admin"].includes(scope.audience))
    throw new ForbiddenError("Administrator access is required.", "role_forbidden");
  if (requested) z.uuid().parse(requested);
  if (scope.campusIds === "all") {
    if (scope.audience !== "super_admin") throw new ForbiddenError("A campus scope is required.");
    return requested ? sql`${column} = ${requested}` : sql`true`;
  }
  if (scope.campusIds.length !== 1 || (requested && requested !== scope.campusIds[0]))
    throw new ForbiddenError("Campus scope mismatch.", "campus_scope_mismatch");
  return sql`${column} = ${scope.campusIds[0]}`;
}

const reasonSchema = z.object({
  code: z.enum(FOLLOWUP_REASON_CODES),
  detail: z.string(),
  nextStep: z.string(),
});
const followupRowSchema = z.object({
  id: z.uuid(),
  campusId: z.uuid(),
  fullName: z.string().nullable(),
  rollNo: z.string().nullable(),
  batch: z.string().nullable(),
  reasons: z.array(reasonSchema).min(1),
});
export type FollowupRow = z.infer<typeof followupRowSchema>;
export interface FollowupPage {
  readonly total: number;
  readonly rows: readonly FollowupRow[];
}

export async function listFollowup(
  scope: Scope,
  query: FollowupQuery,
  db: Executor = getDb(),
  exportAll = false,
): Promise<FollowupPage> {
  const campus = administrativeCampus(scope, sql`s.campus_id`, query.filters.campusId);
  const filters: SQL[] = [
    campus,
    sql`s.status IN ('active', 'invited')`,
    sql`jsonb_array_length(r.reasons) > 0`,
  ];
  const name = sql`CASE WHEN ${overviewFieldVisible(scope, "student", "fullName", sql`s.id`)} THEN s.full_name END`;
  const roll = sql`CASE WHEN ${overviewFieldVisible(scope, "student", "rollNo", sql`s.id`)} THEN s.roll_no::text END`;
  if (query.filters.batchId) filters.push(sql`e.batch_id = ${query.filters.batchId}`);
  if (query.filters.q)
    filters.push(
      sql`(${name} ILIKE ${`%${query.filters.q}%`} OR ${roll} ILIKE ${`%${query.filters.q}%`})`,
    );
  if (query.filters.reason)
    filters.push(sql`r.reasons @> ${JSON.stringify([{ code: query.filters.reason }])}::jsonb`);
  const sort = query.sort.key === "rollNo" ? sql`"rollNo"` : sql`"fullName"`;
  const direction = query.sort.dir === "desc" ? sql`DESC` : sql`ASC`;
  const result = await db.execute<{ data: unknown }>(sql`
    WITH matching AS (
      SELECT s.id, s.campus_id AS "campusId", ${name} AS "fullName", ${roll} AS "rollNo", b.label AS batch, r.reasons
      FROM student s LEFT JOIN enrolment e ON e.student_id = s.id AND e.is_active
      LEFT JOIN batch b ON b.id = e.batch_id
      CROSS JOIN LATERAL (SELECT coalesce(jsonb_agg(jsonb_build_object('code', reason.code, 'detail', reason.detail,
        'nextStep', reason."nextStep") ORDER BY reason.code, reason.detail), '[]'::jsonb) AS reasons
        FROM (${followupReasonRows(scope, sql`s.id`)}) reason) r
      WHERE ${sql.join(filters, sql` AND `)}
    ) SELECT jsonb_build_object('total', (SELECT count(*) FROM matching), 'rows',
      coalesce((SELECT jsonb_agg(page) FROM (SELECT * FROM matching ORDER BY ${sort} ${direction}, id
        LIMIT ${exportAll ? MAX_SYNC_EXPORT_ROWS + 1 : query.pageSize} OFFSET ${exportAll ? 0 : (query.page - 1) * query.pageSize}) page), '[]'::jsonb)) AS data
  `);
  return z
    .object({ total: z.number().int(), rows: z.array(followupRowSchema) })
    .parse(result.rows[0]?.data);
}

const teamSchema = z.object({
  id: z.uuid(),
  userId: z.string(),
  name: z.string(),
  title: z.enum(["campus_manager", "faculty_coordinator", "president", "vice_president", "other"]),
  lastLogin: z.string().nullable(),
  lastActivity: z.string().nullable(),
});
export type CampusTeamRow = z.infer<typeof teamSchema>;

export async function listCampusTeam(
  scope: Scope,
  requested?: string,
  db: Executor = getDb(),
): Promise<readonly CampusTeamRow[]> {
  const campus = administrativeCampus(scope, sql`g.campus_id`, requested);
  const result = await db.execute<{ data: unknown }>(sql`
    SELECT jsonb_build_object('id', g.id, 'userId', u.id, 'name', u.name, 'title', g.title,
      'lastLogin', greatest(u.last_login_at, (SELECT max(created_at) FROM session WHERE user_id = u.id)),
      'lastActivity', greatest(u.last_activity_at, (SELECT max(last_active_at) FROM session WHERE user_id = u.id),
        (SELECT max(at) FROM audit_log WHERE actor_user_id = u.id AND campus_id = g.campus_id))) AS data
    FROM role_assignment g JOIN "user" u ON u.id = g.user_id
    WHERE ${campus} AND g.role = 'campus_admin' AND g.revoked_at IS NULL
    ORDER BY CASE g.title WHEN 'campus_manager' THEN 1 WHEN 'faculty_coordinator' THEN 2 WHEN 'president' THEN 3 WHEN 'vice_president' THEN 4 ELSE 5 END, u.name, g.id
  `);
  return result.rows.map((row) => teamSchema.parse(row.data));
}
