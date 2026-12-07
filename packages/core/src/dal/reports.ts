import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";

import { getDb, type Executor } from "@campus-msot/db";

import { type Scope } from "../authz";
import { MAX_SYNC_EXPORT_ROWS } from "../exports/limits";
import { type AnalyticsFilters } from "../list/analytics";
import { reportKeySchema, type ReportKey, type ReportQuery } from "../list/reports";
import { analyticsCohort, analyticsFilters, analyticsWindow } from "./analytics-scope";
import { administrativeCampus } from "./campus-operations";
import {
  followupReasonRows,
  overviewFieldVisible,
  profileCompletePredicate,
} from "./overview-predicates";

const rowSchema = z.object({
  campusId: z.uuid(),
  campus: z.string(),
  group: z.string(),
  period: z.string(),
  metric: z.string(),
  value: z.number().nullable(),
  denominator: z.number().nullable().default(null),
  unit: z.string().default("count"),
  student: z.string().nullable().default(null),
  rollNo: z.string().nullable().default(null),
  reasons: z.string().nullable().default(null),
  nextStep: z.string().nullable().default(null),
});
export type ReportRow = z.infer<typeof rowSchema>;
export interface ReportPage {
  readonly rows: readonly ReportRow[];
  readonly total: number;
}

function campusLabel(): SQL {
  return sql`coalesce(c.display_label, c.name)`;
}
function month(column: SQL): SQL {
  return sql`to_char(${column} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')`;
}

function comparisonReport(f: AnalyticsFilters): SQL {
  return sql`WITH summary AS (
    SELECT s.campus_id, count(*)::numeric AS students, round(avg(s.total), 1) AS readiness,
      round(100.0 * count(*) FILTER (WHERE EXISTS (SELECT 1 FROM external_account a WHERE a.student_id = s.id AND a.active)) / nullif(count(*), 0), 1) AS participation
    FROM cohort s GROUP BY s.campus_id
  ), decisions AS (
    SELECT s.campus_id, to_char(date_trunc('week', r.decided_at AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS week,
      count(*)::numeric AS decisions, (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM r.decided_at - w.submitted_at) / 3600.0))::numeric AS hours
    FROM work_review r JOIN work_item w ON w.id = r.work_item_id JOIN cohort s ON s.id = w.student_id AND s.campus_id = w.campus_id
    WHERE ${analyticsWindow(sql`r.decided_at`, f)} AND w.deleted_at IS NULL AND w.archived_at IS NULL
    GROUP BY s.campus_id, week
  ) SELECT s.campus_id AS "campusId", ${campusLabel()} AS campus, 'Current cohort'::text AS "group", 'Current'::text AS period, v.metric, v.value, v.unit
    FROM summary s JOIN campus c ON c.id = s.campus_id CROSS JOIN LATERAL (VALUES
      ('Students', s.students, 'count'), ('Readiness average', s.readiness, 'score'), ('Platform participation', s.participation, '%')) v(metric, value, unit)
    UNION ALL SELECT d.campus_id, ${campusLabel()}, 'Verification', d.week, v.metric, v.value, v.unit
    FROM decisions d JOIN campus c ON c.id = d.campus_id CROSS JOIN LATERAL (VALUES
      ('Decisions per week', d.decisions, 'count'), ('Median time to decide', round(d.hours, 2), 'hours')) v(metric, value, unit)`;
}

function readinessReport(scope: Scope, f: AnalyticsFilters): SQL {
  const historicalCampus = administrativeCampus(scope, sql`r.campus_id`, f.campusId);
  return sql`WITH current_groups AS (
    SELECT s.campus_id, coalesce(s.batch_label, 'No batch') || ' · Year ' || coalesce(s.year_of_study::text, 'not mapped') AS cohort,
      count(*)::numeric AS students, round(avg(s.total), 1) AS average,
      count(*) FILTER (WHERE s.category = 'Ready')::numeric AS ready,
      count(*) FILTER (WHERE s.category = 'Almost')::numeric AS almost,
      count(*) FILTER (WHERE s.category = 'Needs Work')::numeric AS needs_work,
      count(*) FILTER (WHERE s.category IS NULL)::numeric AS unscored
    FROM cohort s GROUP BY s.campus_id, s.batch_label, s.year_of_study
  ), historical AS (
    SELECT r.campus_id, b.label || ' · Year ' || coalesce(y.year_of_study::text, 'not mapped') AS cohort, q.label AS period,
      round(avg(r.total), 1) AS average, count(*)::numeric AS students,
      count(*) FILTER (WHERE r.category = 'Ready')::numeric AS ready,
      count(*) FILTER (WHERE r.category = 'Almost')::numeric AS almost,
      count(*) FILTER (WHERE r.category = 'Needs Work')::numeric AS needs_work
    FROM readiness_snapshot_row r JOIN readiness_snapshot q ON q.id = r.snapshot_id JOIN batch b ON b.id = r.batch_id
    LEFT JOIN LATERAL (
      SELECT mapping.year_of_study, mapping.session_id
      FROM batch_session_year mapping JOIN academic_session a ON a.id = mapping.session_id
      WHERE mapping.batch_id = r.batch_id
        AND (q.taken_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN a.starts_on AND a.ends_on
        AND ${f.sessionId ? sql`a.id = ${f.sessionId}` : sql`true`}
      ORDER BY a.is_current DESC, a.starts_on DESC, a.id LIMIT 1
    ) y ON true
    WHERE ${historicalCampus} AND q.status = 'complete' AND q.hidden_at IS NULL AND ${analyticsWindow(sql`q.taken_at`, f)}
      AND ${f.batchId ? sql`r.batch_id = ${f.batchId}` : sql`true`} AND ${f.sectionId ? sql`r.section_id = ${f.sectionId}` : sql`true`}
      AND ${f.category ? sql`r.category = ${f.category}` : sql`true`}
      AND ${f.sessionId ? sql`y.session_id = ${f.sessionId}` : sql`true`} AND ${f.year ? sql`y.year_of_study = ${f.year}` : sql`true`}
      AND ${f.platform ? sql`EXISTS (SELECT 1 FROM external_account e WHERE e.student_id = r.student_id AND e.active AND e.platform = ${f.platform})` : sql`true`}
    GROUP BY r.campus_id, b.label, y.year_of_study, q.label
  ) SELECT s.campus_id AS "campusId", ${campusLabel()} AS campus, s.cohort AS "group", 'Current'::text AS period, v.metric, v.value,
      CASE WHEN v.metric = 'Readiness average' THEN 'score' ELSE 'count' END AS unit
    FROM current_groups s JOIN campus c ON c.id = s.campus_id CROSS JOIN LATERAL (VALUES
      ('Students', s.students), ('Readiness average', s.average), ('Ready', s.ready), ('Almost', s.almost), ('Needs Work', s.needs_work), ('Unscored', s.unscored)) v(metric, value)
    UNION ALL SELECT h.campus_id, ${campusLabel()}, h.cohort, h.period, v.metric, v.value, CASE WHEN v.metric = 'Snapshot average' THEN 'score' ELSE 'count' END
    FROM historical h JOIN campus c ON c.id = h.campus_id CROSS JOIN LATERAL (VALUES
      ('Snapshot average', h.average), ('Snapshot students', h.students), ('Ready', h.ready), ('Almost', h.almost), ('Needs Work', h.needs_work)) v(metric, value)`;
}

function adoptionReport(f: AnalyticsFilters): SQL {
  return sql`WITH current_groups AS (
    SELECT s.campus_id, count(*)::numeric AS students, count(*) FILTER (WHERE ${profileCompletePredicate(sql`s.id`)})::numeric AS complete FROM cohort s GROUP BY s.campus_id
  ), links AS (
    SELECT s.campus_id, a.platform::text AS platform, count(*)::numeric AS linked FROM cohort s JOIN external_account a ON a.student_id = s.id AND a.active
    WHERE ${f.platform ? sql`a.platform = ${f.platform}` : sql`true`} GROUP BY s.campus_id, a.platform
  ), history AS (
    SELECT s.campus_id, ${month(sql`p.profile_completed_at`)} AS period, 'First profile completion'::text AS metric, count(*)::numeric AS value
    FROM cohort s JOIN student_profile p ON p.student_id = s.id WHERE p.profile_completed_at IS NOT NULL AND ${analyticsWindow(sql`p.profile_completed_at`, f)} GROUP BY s.campus_id, period
    UNION ALL SELECT s.campus_id, ${month(sql`a.created_at`)}, a.platform::text || ' link recorded', count(*)::numeric
    FROM cohort s JOIN external_account a ON a.student_id = s.id WHERE ${analyticsWindow(sql`a.created_at`, f)}
      AND ${f.platform ? sql`a.platform = ${f.platform}` : sql`true`} GROUP BY s.campus_id, a.platform, ${month(sql`a.created_at`)}
  ) SELECT s.campus_id AS "campusId", ${campusLabel()} AS campus, 'Profile'::text AS "group", 'Current'::text AS period, 'Profile complete'::text AS metric, s.complete AS value, s.students AS denominator, 'count'::text AS unit
    FROM current_groups s JOIN campus c ON c.id = s.campus_id
    UNION ALL SELECT s.campus_id, ${campusLabel()}, 'Profile', 'Current', 'Profile completion %', round(100.0 * s.complete / nullif(s.students, 0), 1), s.students, '%' FROM current_groups s JOIN campus c ON c.id = s.campus_id
    UNION ALL SELECT l.campus_id, ${campusLabel()}, l.platform, 'Current', 'Platform linked %', round(100.0 * l.linked / nullif(s.students, 0), 1), s.students, '%' FROM links l JOIN current_groups s ON s.campus_id = l.campus_id JOIN campus c ON c.id = l.campus_id
    UNION ALL SELECT h.campus_id, ${campusLabel()}, 'Retained history', h.period, h.metric, h.value, null::numeric, 'count' FROM history h JOIN campus c ON c.id = h.campus_id`;
}

function codingReport(f: AnalyticsFilters): SQL {
  return sql`WITH observations AS (
    SELECT DISTINCT ON (m.student_id, m.platform, ${month(sql`m.captured_at`)}) m.*, s.campus_id, ${month(sql`m.captured_at`)} AS period
    FROM coding_metrics_history m JOIN cohort s ON s.id = m.student_id
    WHERE m.platform IN ('leetcode', 'codeforces', 'codechef') AND ${analyticsWindow(sql`m.captured_at`, f)}
      AND ${f.platform ? sql`m.platform = ${f.platform}` : sql`true`}
    ORDER BY m.student_id, m.platform, ${month(sql`m.captured_at`)}, m.captured_at DESC, m.id DESC
  ), grouped AS (
    SELECT campus_id, platform::text AS platform, period, count(*)::numeric AS participants, round(avg(rating), 1) AS rating,
      round(avg(problem_points), 1) AS points, round(avg(solved_total), 1) AS solved FROM observations GROUP BY campus_id, platform, period
  ), participants AS (
    SELECT s.campus_id, a.platform::text AS platform, count(*)::numeric AS participants
    FROM cohort s JOIN external_account a ON a.student_id = s.id AND a.active AND a.platform IN ('leetcode', 'codeforces', 'codechef')
    WHERE ${f.platform ? sql`a.platform = ${f.platform}` : sql`true`} GROUP BY s.campus_id, a.platform
  ) SELECT g.campus_id AS "campusId", ${campusLabel()} AS campus, g.platform AS "group", g.period, v.metric, v.value, v.unit
    FROM grouped g JOIN campus c ON c.id = g.campus_id CROSS JOIN LATERAL (VALUES
      ('Participants observed', g.participants, 'count'), ('Average rating', g.rating, 'rating'), ('Average problem points', g.points, 'points'), ('Average problems solved', g.solved, 'problems')) v(metric, value, unit)
    UNION ALL SELECT p.campus_id, ${campusLabel()}, p.platform, 'Current', 'Linked participants', p.participants, 'count' FROM participants p JOIN campus c ON c.id = p.campus_id`;
}

function ossReport(f: AnalyticsFilters): SQL {
  return sql`WITH events AS (
    SELECT s.campus_id, p.student_id, p.repository_id, 'Opened'::text AS event, p.gh_created_at AS at FROM cohort s JOIN gh_pull_request p ON p.student_id = s.id JOIN external_account a ON a.id = p.external_account_id AND a.active WHERE p.qualifying
    UNION ALL SELECT s.campus_id, p.student_id, p.repository_id, 'Merged', p.merged_at FROM cohort s JOIN gh_pull_request p ON p.student_id = s.id JOIN external_account a ON a.id = p.external_account_id AND a.active WHERE p.qualifying AND p.merged_at IS NOT NULL
    UNION ALL SELECT s.campus_id, p.student_id, p.repository_id, 'Closed unmerged', p.closed_at FROM cohort s JOIN gh_pull_request p ON p.student_id = s.id JOIN external_account a ON a.id = p.external_account_id AND a.active WHERE p.qualifying AND p.closed_at IS NOT NULL AND p.merged_at IS NULL
  ), grouped AS (
    SELECT e.campus_id, ${month(sql`e.at`)} AS period,
      count(*) FILTER (WHERE event = 'Opened')::numeric AS opened, count(*) FILTER (WHERE event = 'Merged')::numeric AS merged,
      count(*) FILTER (WHERE event = 'Closed unmerged')::numeric AS closed,
      count(DISTINCT e.student_id)::numeric AS contributors, count(DISTINCT o.id) FILTER (WHERE o.type = 'Organization')::numeric AS organisations
    FROM events e JOIN gh_repository r ON r.id = e.repository_id JOIN gh_owner o ON o.id = r.owner_id
    WHERE ${analyticsWindow(sql`e.at`, f)} GROUP BY e.campus_id, ${month(sql`e.at`)}
  ) SELECT g.campus_id AS "campusId", ${campusLabel()} AS campus, 'Qualifying PR activity'::text AS "group", g.period, v.metric, v.value
    FROM grouped g JOIN campus c ON c.id = g.campus_id CROSS JOIN LATERAL (VALUES
      ('Opened', g.opened), ('Merged', g.merged), ('Closed unmerged', g.closed), ('Organisations', g.organisations), ('Contributing students', g.contributors)) v(metric, value)`;
}

function verificationReport(f: AnalyticsFilters): SQL {
  return sql`WITH work AS (
    SELECT w.*, s.campus_id AS scoped_campus FROM work_item w JOIN cohort s ON s.id = w.student_id AND s.campus_id = w.campus_id
    WHERE w.kind IN ('project', 'achievement') AND w.deleted_at IS NULL AND w.archived_at IS NULL AND ${analyticsWindow(sql`coalesce(w.submitted_at, w.created_at)`, f)}
  ), status AS (SELECT scoped_campus, kind, status AS bucket, count(*)::numeric AS value FROM work GROUP BY scoped_campus, kind, status),
  ages AS (SELECT scoped_campus, kind, CASE WHEN submitted_at IS NULL THEN 'Submission date not recorded' WHEN now() - submitted_at < interval '7 days' THEN 'Under 7 days' WHEN now() - submitted_at < interval '30 days' THEN '7–29 days' ELSE '30 days or more' END AS bucket, count(*)::numeric AS value
    FROM work WHERE status IN ('pending', 'correction_pending') GROUP BY scoped_campus, kind, bucket),
  approvals AS (SELECT s.campus_id, w.kind, count(*) FILTER (WHERE r.decision = 'verified')::numeric AS approved, count(*)::numeric AS decisions
    FROM work_review r JOIN work_item w ON w.id = r.work_item_id JOIN cohort s ON s.id = w.student_id AND s.campus_id = w.campus_id
    WHERE w.kind IN ('project', 'achievement') AND w.deleted_at IS NULL AND w.archived_at IS NULL AND ${analyticsWindow(sql`r.decided_at`, f)} GROUP BY s.campus_id, w.kind)
  SELECT s.scoped_campus AS "campusId", ${campusLabel()} AS campus, s.kind AS "group", 'Current'::text AS period, 'Status: ' || s.bucket AS metric, s.value, null::numeric AS denominator, 'count'::text AS unit FROM status s JOIN campus c ON c.id = s.scoped_campus
    UNION ALL SELECT a.scoped_campus, ${campusLabel()}, a.kind, 'Current', 'Pending age: ' || a.bucket, a.value, null::numeric, 'count' FROM ages a JOIN campus c ON c.id = a.scoped_campus
    UNION ALL SELECT a.campus_id, ${campusLabel()}, a.kind, 'Selected decision window', 'Approval rate', round(100.0 * a.approved / nullif(a.decisions, 0), 1), a.decisions, '%' FROM approvals a JOIN campus c ON c.id = a.campus_id`;
}

function opportunityReport(scope: Scope, f: AnalyticsFilters): SQL {
  const campus = administrativeCampus(scope, sql`c.id`, f.campusId);
  return sql`WITH listings AS (
    SELECT c.id AS campus_id, o.*, CASE WHEN o.publish_status = 'archived' THEN 'Archived' WHEN o.deadline_at < now() THEN 'Closed' WHEN o.opens_at > now() THEN 'Upcoming' WHEN o.deadline_at <= now() + interval '7 days' THEN 'Closing soon' ELSE 'Open' END AS deadline,
      EXISTS (SELECT 1 FROM cohort s JOIN batch b ON b.id = s.batch_id LEFT JOIN program p ON p.id = b.program_id
        WHERE s.campus_id = c.id AND s.status = 'active'
          AND (cardinality(o.elig_years) = 0 OR s.year_of_study = ANY(o.elig_years))
          AND (cardinality(o.elig_degrees) = 0 OR lower(split_part(p.code, '-', 1)) = ANY(SELECT lower(x) FROM unnest(o.elig_degrees) x))
          AND (cardinality(o.elig_branches) = 0 OR lower(substring(p.code FROM position('-' IN p.code) + 1)) = ANY(SELECT lower(x) FROM unnest(o.elig_branches) x))) AS roster_match
    FROM campus c JOIN opportunity o ON ((o.owner_scope = 'campus' AND o.owner_campus_id = c.id) OR (o.owner_scope = 'global' AND (o.targets_all OR EXISTS (SELECT 1 FROM opportunity_target_campus t WHERE t.opportunity_id = o.id AND t.campus_id = c.id))))
    WHERE ${campus} AND c.status <> 'archived' AND o.publish_status IN ('published', 'archived') AND ${analyticsWindow(sql`o.created_at`, f)}
  ), categories AS (SELECT campus_id, category, count(*)::numeric AS listings, count(*) FILTER (WHERE roster_match)::numeric AS eligible FROM listings GROUP BY campus_id, category),
  deadlines AS (SELECT campus_id, deadline, count(*)::numeric AS listings FROM listings GROUP BY campus_id, deadline),
  bookmarks AS (SELECT s.campus_id, count(*)::numeric AS bookmarks FROM opportunity_bookmark b JOIN cohort s ON s.id = b.student_id JOIN listings l ON l.id = b.opportunity_id AND l.campus_id = s.campus_id GROUP BY s.campus_id)
  SELECT l.campus_id AS "campusId", ${campusLabel()} AS campus, l.category::text AS "group", 'Current'::text AS period, v.metric, v.value FROM categories l JOIN campus c ON c.id = l.campus_id CROSS JOIN LATERAL (VALUES ('Listings', l.listings), ('Listings matching at least one active student', l.eligible)) v(metric, value)
    UNION ALL SELECT d.campus_id, ${campusLabel()}, d.deadline, 'Current', 'Deadline status', d.listings FROM deadlines d JOIN campus c ON c.id = d.campus_id
    UNION ALL SELECT b.campus_id, ${campusLabel()}, 'Saved opportunities', 'Selected window', 'Bookmarks', b.bookmarks FROM bookmarks b JOIN campus c ON c.id = b.campus_id
    UNION ALL SELECT l.campus_id, ${campusLabel()}, 'Manual', 'Current', 'Source mix', count(*)::numeric FROM listings l JOIN campus c ON c.id = l.campus_id GROUP BY l.campus_id, c.name, c.display_label`;
}

/** SGPA is the only academic mark kept: average SGPA and coverage per campus and semester. */
function sgpaReport(): SQL {
  return sql`WITH semesters AS (
    SELECT s.campus_id, r.semester_no, count(*)::numeric AS students, round(avg(r.sgpa), 2) AS average
    FROM cohort s JOIN semester_result r ON r.student_id = s.id GROUP BY s.campus_id, r.semester_no
  ) SELECT g.campus_id AS "campusId", ${campusLabel()} AS campus, 'Semester ' || g.semester_no AS "group", 'All published'::text AS period,
      v.metric, v.value, g.students AS denominator, v.unit FROM semesters g JOIN campus c ON c.id = g.campus_id CROSS JOIN LATERAL (VALUES
        ('Students with SGPA', g.students, 'count'), ('Average SGPA', g.average, 'sgpa')) v(metric, value, unit)`;
}

function actionReport(scope: Scope, f: AnalyticsFilters): SQL {
  return sql`SELECT s.campus_id AS "campusId", ${campusLabel()} AS campus,
    coalesce(s.batch_label, 'No batch') AS "group", 'Current'::text AS period, 'Students requiring action'::text AS metric, 1::numeric AS value,
    CASE WHEN ${overviewFieldVisible(scope, "student", "fullName", sql`s.id`)} THEN p.full_name END AS student,
    CASE WHEN ${overviewFieldVisible(scope, "student", "rollNo", sql`s.id`)} THEN p.roll_no::text END AS "rollNo",
    string_agg(r.code || ': ' || r.detail, '; ' ORDER BY r.code, r.detail) AS reasons,
    string_agg(r."nextStep", '; ' ORDER BY r.code, r.detail) AS "nextStep"
    FROM cohort s JOIN student p ON p.id = s.id JOIN campus c ON c.id = s.campus_id
    CROSS JOIN LATERAL (${followupReasonRows(scope, sql`s.id`)}) r
    WHERE ${analyticsWindow(sql`s.created_at`, f)}
    GROUP BY s.id, s.campus_id, s.batch_label, c.name, c.display_label, p.full_name, p.roll_no`;
}

function reportSql(scope: Scope, key: ReportKey, f: AnalyticsFilters): SQL {
  switch (key) {
    case "campus-comparison":
      return comparisonReport(f);
    case "readiness":
      return readinessReport(scope, f);
    case "profile-adoption":
      return adoptionReport(f);
    case "coding":
      return codingReport(f);
    case "open-source":
      return ossReport(f);
    case "verification":
      return verificationReport(f);
    case "opportunities":
      return opportunityReport(scope, f);
    case "sgpa":
      return sgpaReport();
    case "action-required":
      return actionReport(scope, f);
  }
}

export async function getReport(
  scope: Scope,
  inputKey: ReportKey,
  query: ReportQuery,
  db: Executor = getDb(),
  exportAll = false,
): Promise<ReportPage> {
  const key = reportKeySchema.parse(inputKey);
  const filters = analyticsFilters(query.filters);
  administrativeCampus(scope, sql`c.id`, filters.campusId);
  const order = sql.identifier(query.sort.key);
  const direction = query.sort.dir === "desc" ? sql`DESC` : sql`ASC`;
  const result = await db.execute<{ data: unknown }>(sql`
    WITH cohort AS (${analyticsCohort(scope, filters)}), matching AS (${reportSql(scope, key, filters)})
    SELECT jsonb_build_object('total', (SELECT count(*) FROM matching), 'rows', coalesce((SELECT jsonb_agg(page) FROM
      (SELECT * FROM matching ORDER BY ${order} ${direction} NULLS LAST, "campusId", "group", period, metric, to_jsonb(matching)::text
        LIMIT ${exportAll ? MAX_SYNC_EXPORT_ROWS + 1 : query.pageSize} OFFSET ${exportAll ? 0 : (query.page - 1) * query.pageSize}) page), '[]'::jsonb)) AS data`);
  return z
    .object({ total: z.number().int().nonnegative(), rows: z.array(rowSchema) })
    .parse(result.rows[0]?.data);
}
