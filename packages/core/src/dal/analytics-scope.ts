import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";

import { getDb, type Executor } from "@campus-msot/db";

import { ForbiddenError, ValidationError, type Scope } from "../authz";
import { ANALYTICS_FILTERS, type AnalyticsFilters } from "../list/analytics";
import { administrativeCampus } from "./campus-operations";

export function analyticsFilters(filters: AnalyticsFilters): AnalyticsFilters {
  const parsed = z.object(ANALYTICS_FILTERS).partial().strict().safeParse(filters);
  if (!parsed.success) throw new ValidationError("Invalid analytics filters.");
  if (parsed.data.from && parsed.data.to && parsed.data.from > parsed.data.to)
    throw new ValidationError("Start date must be on or before end date.");
  return parsed.data;
}

export function assertComparisonScope(scope: Scope): void {
  administrativeCampus(scope, sql`c.id`);
  if (scope.audience !== "super_admin" || scope.campusIds !== "all")
    throw new ForbiddenError("Cross-campus comparisons require HQ access.", "role_forbidden");
}

export function analyticsWindow(column: SQL, filters: AnalyticsFilters): SQL {
  return sql.join(
    [
      filters.from
        ? sql`${column} >= ${filters.from}::date::timestamp AT TIME ZONE 'Asia/Kolkata'`
        : sql`true`,
      filters.to
        ? sql`${column} < (${filters.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'`
        : sql`true`,
    ],
    sql` AND `,
  );
}

export function analyticsCohort(scope: Scope, input: AnalyticsFilters): SQL {
  const f = analyticsFilters(input);
  const campus = administrativeCampus(scope, sql`s.campus_id`, f.campusId);
  return sql`SELECT s.id, s.campus_id, s.status, s.activated_at, s.created_at,
    e.batch_id, e.section_id, b.label AS batch_label, y.year_of_study,
    r.total, r.category
    FROM student s JOIN campus c ON c.id = s.campus_id
    LEFT JOIN enrolment e ON e.student_id = s.id AND e.is_active
    LEFT JOIN batch b ON b.id = e.batch_id
    LEFT JOIN batch_session_year y ON y.batch_id = b.id AND y.session_id = coalesce(${f.sessionId ?? null}::uuid, (SELECT id FROM academic_session WHERE is_current))
    LEFT JOIN readiness_score_current r ON r.student_id = s.id
    WHERE ${campus} AND c.status <> 'archived' AND s.status IN ('active', 'invited')
      AND ${f.batchId ? sql`e.batch_id = ${f.batchId}` : sql`true`}
      AND ${f.sectionId ? sql`e.section_id = ${f.sectionId}` : sql`true`}
      AND ${f.category ? sql`r.category = ${f.category}` : sql`true`}
      AND ${f.sessionId ? sql`y.session_id IS NOT NULL` : sql`true`}
      AND ${
        f.year
          ? sql`EXISTS (SELECT 1 FROM batch_session_year byear JOIN academic_session ys ON ys.id = byear.session_id
        WHERE byear.batch_id = b.id AND byear.year_of_study = ${f.year}
        AND ${f.sessionId ? sql`ys.id = ${f.sessionId}` : sql`ys.is_current`})`
          : sql`true`
      }
      AND ${f.platform ? sql`EXISTS (SELECT 1 FROM external_account a WHERE a.student_id = s.id AND a.active AND a.platform = ${f.platform})` : sql`true`}`;
}

const option = z.object({ id: z.uuid(), label: z.string() });
const optionsSchema = z.object({
  campuses: z.array(option),
  sessions: z.array(option),
  batches: z.array(option.extend({ campusId: z.uuid() })),
  sections: z.array(option.extend({ batchId: z.uuid() })),
});
export type AnalyticsOptions = z.infer<typeof optionsSchema>;

export async function getAnalyticsOptions(
  scope: Scope,
  db: Executor = getDb(),
): Promise<AnalyticsOptions> {
  const campus = administrativeCampus(scope, sql`c.id`);
  const result = await db.execute<{ data: unknown }>(sql`
    WITH campuses AS (SELECT c.id, coalesce(c.display_label, c.name) AS label FROM campus c WHERE ${campus} AND c.status <> 'archived')
    SELECT jsonb_build_object(
      'campuses', (SELECT coalesce(jsonb_agg(c ORDER BY label, id), '[]') FROM campuses c),
      'sessions', (SELECT coalesce(jsonb_agg(s ORDER BY starts_on DESC), '[]') FROM
        (SELECT id, label, starts_on FROM academic_session) s),
      'batches', (SELECT coalesce(jsonb_agg(b ORDER BY label, id), '[]') FROM
        (SELECT b.id, b.label, b.campus_id AS "campusId" FROM batch b JOIN campuses c ON c.id = b.campus_id WHERE b.status = 'active') b),
      'sections', (SELECT coalesce(jsonb_agg(s ORDER BY label, id), '[]') FROM
        (SELECT s.id, s.code AS label, s.batch_id AS "batchId" FROM section s JOIN batch b ON b.id = s.batch_id JOIN campuses c ON c.id = b.campus_id) s)
    ) AS data`);
  return optionsSchema.parse(result.rows[0]?.data);
}
