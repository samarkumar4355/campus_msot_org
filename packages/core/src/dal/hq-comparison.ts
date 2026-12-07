import { sql } from "drizzle-orm";
import { z } from "zod";

import { getDb, type Executor } from "@campus-msot/db";

import { type Scope } from "../authz";
import { ANALYTICS_PLATFORMS, type AnalyticsFilters } from "../list/analytics";
import {
  analyticsCohort,
  analyticsFilters,
  analyticsWindow,
  assertComparisonScope,
} from "./analytics-scope";
import { profileCompletePredicate } from "./overview-predicates";

const count = z.number().int().nonnegative();
const nullable = z.number().nullable();
const comparisonSchema = z.object({
  campusId: z.uuid(),
  campus: z.string(),
  students: count,
  activationPct: nullable,
  profilePct: nullable,
  readiness: nullable,
  ready: count,
  almost: count,
  needsWork: count,
  unscored: count,
  platforms: z.array(
    z.object({ platform: z.enum(ANALYTICS_PLATFORMS), linked: count, percent: nullable }),
  ),
  leetcodeMedian: nullable,
  codeforcesMedian: nullable,
  prsOpen: count,
  prsMerged: count,
  prsClosed: count,
  contributorsPct: nullable,
  verifiedProjects: count,
  hackathonPoints: nullable,
  liveOpportunities: count,
  verificationBacklog: count,
  /** Mean of each student's average SGPA (SGPA is the only academic mark kept). */
  sgpa: nullable,
});
export type CampusComparisonRow = z.infer<typeof comparisonSchema>;
const trendSchema = z.object({
  snapshotId: z.uuid(),
  snapshot: z.string(),
  campusId: z.uuid(),
  campus: z.string(),
  configVersionId: z.uuid(),
  count,
  average: z.number(),
  ready: count,
  almost: count,
  needsWork: count,
});
export type CampusSnapshotTrend = z.infer<typeof trendSchema>;

export async function getHqComparison(
  scope: Scope,
  input: AnalyticsFilters,
  db: Executor = getDb(),
): Promise<readonly CampusComparisonRow[]> {
  assertComparisonScope(scope);
  const f = analyticsFilters(input);
  const result = await db.execute<{ data: unknown }>(sql`
    WITH cohort AS (${analyticsCohort(scope, f)}),
    campuses AS (SELECT id, coalesce(display_label, name) AS label FROM campus WHERE status <> 'archived'
      AND ${f.campusId ? sql`id = ${f.campusId}` : sql`true`}),
    student_stats AS (
      SELECT s.campus_id, count(*) AS students,
        round(100.0 * count(*) FILTER (WHERE s.activated_at IS NOT NULL) / nullif(count(*), 0), 1) AS activated,
        round(100.0 * count(*) FILTER (WHERE ${profileCompletePredicate(sql`s.id`)}) / nullif(count(*), 0), 1) AS complete,
        round(avg(s.total), 1) AS readiness,
        count(*) FILTER (WHERE s.category = 'Ready') AS ready,
        count(*) FILTER (WHERE s.category = 'Almost') AS almost,
        count(*) FILTER (WHERE s.category = 'Needs Work') AS needs_work,
        count(*) FILTER (WHERE s.category IS NULL) AS unscored,
        round(avg(sg.mean), 2) AS sgpa
      FROM cohort s LEFT JOIN (SELECT student_id, avg(sgpa) AS mean FROM semester_result GROUP BY student_id) sg
        ON sg.student_id = s.id GROUP BY s.campus_id
    ), metrics AS (
      SELECT s.campus_id,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY m.problem_points) FILTER (WHERE m.platform = 'leetcode') AS lc,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY m.rating) FILTER (WHERE m.platform = 'codeforces') AS cf
      FROM cohort s JOIN coding_metrics_current m ON m.student_id = s.id
      JOIN external_account a ON a.student_id = s.id AND a.platform = m.platform AND a.active
      WHERE ${analyticsWindow(sql`m.as_of`, f)} GROUP BY s.campus_id
    ), prs AS (
      SELECT s.campus_id, count(*) FILTER (WHERE p.state = 'open' AND p.merged_at IS NULL) AS open,
        count(*) FILTER (WHERE p.merged_at IS NOT NULL) AS merged,
        count(*) FILTER (WHERE p.state = 'closed' AND p.merged_at IS NULL) AS closed,
        count(DISTINCT p.student_id) AS contributors
      FROM cohort s JOIN gh_pull_request p ON p.student_id = s.id AND p.qualifying
      JOIN external_account a ON a.id = p.external_account_id AND a.active
      WHERE ${analyticsWindow(sql`p.gh_created_at`, f)} GROUP BY s.campus_id
    ), work AS (
      SELECT s.campus_id, count(*) FILTER (WHERE w.kind = 'project' AND w.status = 'verified') AS projects,
        count(*) FILTER (WHERE w.status IN ('pending', 'correction_pending')) AS pending,
        sum(CASE WHEN w.kind = 'hackathon' AND w.status = 'verified' THEN
          (v.config -> 'hackathons' -> 'levels' ->> h.level)::numeric *
          (v.config -> 'hackathons' -> 'results' ->> h.result)::numeric END) AS hackathons
      FROM cohort s JOIN work_item w ON w.student_id = s.id AND w.campus_id = s.campus_id AND w.deleted_at IS NULL AND w.archived_at IS NULL
      LEFT JOIN hackathon_entry h ON h.work_item_id = w.id
      LEFT JOIN scoring_config_version v ON v.status = 'active'
      WHERE ${analyticsWindow(sql`coalesce(w.submitted_at, w.created_at)`, f)} GROUP BY s.campus_id
    )
    SELECT jsonb_build_object('campusId', c.id, 'campus', c.label, 'students', coalesce(s.students, 0),
      'activationPct', s.activated, 'profilePct', s.complete, 'readiness', s.readiness,
      'ready', coalesce(s.ready, 0), 'almost', coalesce(s.almost, 0), 'needsWork', coalesce(s.needs_work, 0), 'unscored', coalesce(s.unscored, 0),
      'platforms', (SELECT jsonb_agg(jsonb_build_object('platform', platform, 'linked', linked,
        'percent', round(100.0 * linked / nullif(s.students, 0), 1)) ORDER BY platform)
        FROM (SELECT platforms.value AS platform, (SELECT count(*) FROM external_account a JOIN cohort x ON x.id = a.student_id
          WHERE x.campus_id = c.id AND a.active AND a.platform::text = platforms.value) AS linked
          FROM unnest(ARRAY[${sql.join(
            ANALYTICS_PLATFORMS.map((platform) => sql`${platform}`),
            sql`, `,
          )}]::text[]) platforms(value)) adoption),
      'leetcodeMedian', m.lc, 'codeforcesMedian', m.cf,
      'prsOpen', coalesce(p.open, 0), 'prsMerged', coalesce(p.merged, 0), 'prsClosed', coalesce(p.closed, 0),
      'contributorsPct', round(100.0 * coalesce(p.contributors, 0) / nullif(s.students, 0), 1),
      'verifiedProjects', coalesce(w.projects, 0), 'hackathonPoints', CASE WHEN EXISTS (SELECT 1 FROM scoring_config_version WHERE status = 'active') THEN coalesce(w.hackathons, 0) END,
      'verificationBacklog', coalesce(w.pending, 0) + (SELECT count(*) FROM manual_stat_submission m JOIN cohort x ON x.id = m.student_id
        WHERE x.campus_id = c.id AND m.status = 'pending' AND ${analyticsWindow(sql`m.created_at`, f)}), 'sgpa', s.sgpa,
      'liveOpportunities', (SELECT count(*) FROM opportunity o WHERE o.publish_status = 'published'
        AND (o.opens_at IS NULL OR o.opens_at <= now()) AND (o.deadline_at IS NULL OR o.deadline_at >= now())
        AND ${analyticsWindow(sql`o.created_at`, f)}
        AND ((o.owner_scope = 'campus' AND o.owner_campus_id = c.id) OR (o.owner_scope = 'global'
          AND (o.targets_all OR EXISTS (SELECT 1 FROM opportunity_target_campus t WHERE t.opportunity_id = o.id AND t.campus_id = c.id)))))
    ) AS data FROM campuses c LEFT JOIN student_stats s ON s.campus_id = c.id
      LEFT JOIN metrics m ON m.campus_id = c.id LEFT JOIN prs p ON p.campus_id = c.id LEFT JOIN work w ON w.campus_id = c.id
    ORDER BY c.label, c.id`);
  return result.rows.map((row) => comparisonSchema.parse(row.data));
}

export async function getHqSnapshotTrends(
  scope: Scope,
  input: AnalyticsFilters,
  db: Executor = getDb(),
): Promise<readonly CampusSnapshotTrend[]> {
  assertComparisonScope(scope);
  const f = analyticsFilters(input);
  const result = await db.execute<{ data: unknown }>(sql`
    SELECT jsonb_build_object('snapshotId', q.id, 'snapshot', q.label, 'campusId', r.campus_id,
      'campus', coalesce(c.display_label, c.name), 'configVersionId', q.config_version_id,
      'count', count(*), 'average', round(avg(r.total), 1),
      'ready', count(*) FILTER (WHERE r.category = 'Ready'), 'almost', count(*) FILTER (WHERE r.category = 'Almost'),
      'needsWork', count(*) FILTER (WHERE r.category = 'Needs Work')) AS data
    FROM readiness_snapshot_row r JOIN readiness_snapshot q ON q.id = r.snapshot_id JOIN campus c ON c.id = r.campus_id
    WHERE q.status = 'complete' AND q.hidden_at IS NULL AND ${analyticsWindow(sql`q.taken_at`, f)}
      AND ${f.campusId ? sql`r.campus_id = ${f.campusId}` : sql`true`}
      AND ${f.batchId ? sql`r.batch_id = ${f.batchId}` : sql`true`}
      AND ${f.sectionId ? sql`r.section_id = ${f.sectionId}` : sql`true`}
      AND ${f.category ? sql`r.category = ${f.category}` : sql`true`}
      AND ${
        f.sessionId || f.year
          ? sql`EXISTS (SELECT 1 FROM batch_session_year y JOIN academic_session a ON a.id = y.session_id
        WHERE y.batch_id = r.batch_id AND ${f.sessionId ? sql`a.id = ${f.sessionId}` : sql`a.is_current`}
        AND ${f.year ? sql`y.year_of_study = ${f.year}` : sql`true`})`
          : sql`true`
      }
      AND ${f.platform ? sql`EXISTS (SELECT 1 FROM external_account a WHERE a.student_id = r.student_id AND a.active AND a.platform = ${f.platform})` : sql`true`}
    GROUP BY q.id, q.label, q.config_version_id, q.taken_at, r.campus_id, c.display_label, c.name
    ORDER BY q.taken_at, q.label, c.name, r.campus_id`);
  return result.rows.map((row) => trendSchema.parse(row.data));
}
