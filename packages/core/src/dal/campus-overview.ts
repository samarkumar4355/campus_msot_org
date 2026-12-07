import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";

import { getDb, type Executor } from "@campus-msot/db";

import { ForbiddenError, type Scope } from "../authz";
import { assertValidScope } from "./index";
import {
  followupPredicate,
  overviewFieldVisible,
  profileCompletePredicate,
} from "./overview-predicates";

const count = z.number().int().nonnegative();
const studentsSchema = z.object({ total: count, active: count, inactive: count, invited: count });
const profilesSchema = z.object({
  total: count,
  complete: count,
  percent: z.number().nullable(),
  missingGithub: count,
  missingLinkedin: count,
  missingResume: count,
  missingLeetcode: count,
});
const batchReadinessSchema = z.object({
  batchId: z.uuid(),
  label: z.string(),
  ready: count,
  almost: count,
  needsWork: count,
  unscored: count,
});
const readinessSchema = z.object({
  average: z.number().nullable(),
  ready: count,
  almost: count,
  needsWork: count,
  unscored: count,
  batches: z.array(batchReadinessSchema),
});
const platformSchema = z.enum([
  "github",
  "leetcode",
  "codeforces",
  "codechef",
  "gfg",
  "hackerrank",
]);
const codingSchema = z.object({
  total: count,
  platforms: z.array(
    z.object({ platform: platformSchema, linked: count, percent: z.number().nullable() }),
  ),
  leaders: z.array(
    z.object({
      platform: platformSchema,
      batchId: z.uuid(),
      batchLabel: z.string(),
      studentId: z.uuid(),
      name: z.string().nullable(),
      rank: count,
      score: z.number(),
    }),
  ),
});
const ossSchema = z.object({
  open: count,
  merged: count,
  closed: count,
  contributors: count,
  synced: count,
  pendingDisqualifications: z.null(),
});
const verificationSchema = z.object({
  pending: count,
  oldestDays: z.number().nullable(),
  olderThanSeven: count,
});
const upcomingItemSchema = z.object({ id: z.uuid(), title: z.string(), at: z.string() });
const scheduleSchema = z.object({
  deadlines: count,
  events: count,
  opportunities: z.array(upcomingItemSchema),
  upcomingEvents: z.array(upcomingItemSchema),
});
const followupSchema = z.object({ count });
const activitySchema = z.object({
  count,
  recent: z.array(
    z.object({ id: z.uuid(), at: z.string(), action: z.string(), entityType: z.string() }),
  ),
});

export type OverviewStudents = z.output<typeof studentsSchema>;
export type OverviewProfiles = z.output<typeof profilesSchema>;
export type OverviewReadiness = z.output<typeof readinessSchema>;
export type OverviewCoding = z.output<typeof codingSchema>;
export type OverviewOss = z.output<typeof ossSchema>;
export type OverviewVerification = z.output<typeof verificationSchema>;
export type OverviewSchedule = z.output<typeof scheduleSchema>;
export type OverviewFollowup = z.output<typeof followupSchema>;
export type OverviewActivity = z.output<typeof activitySchema>;

export interface CampusOverview {
  readonly campusId: string;
  readonly students: OverviewStudents;
  readonly profiles: OverviewProfiles;
  readonly readiness: OverviewReadiness;
  readonly coding: OverviewCoding;
  readonly oss: OverviewOss;
  readonly verification: OverviewVerification;
  readonly schedule: OverviewSchedule;
  readonly followup: OverviewFollowup;
  readonly activity: OverviewActivity;
}

export function overviewCampusId(scope: Scope, requestedCampusId?: string): string {
  assertValidScope(scope);
  if (!["campus_admin_staff", "campus_admin_student", "super_admin"].includes(scope.audience))
    throw new ForbiddenError("Campus overview requires administrative access.", "role_forbidden");
  const campusId =
    requestedCampusId ?? (scope.campusIds === "all" ? undefined : scope.campusIds[0]);
  if (!z.uuid().safeParse(campusId).success || !campusId)
    throw new ForbiddenError("Select one campus to view its overview.", "campus_scope_mismatch");
  if (scope.campusIds !== "all" && !scope.campusIds.includes(campusId))
    throw new ForbiddenError(
      "Requested campus is outside the assigned grant.",
      "campus_scope_mismatch",
    );
  return campusId;
}

async function summary<T>(db: Executor, shape: z.ZodType<T>, query: SQL): Promise<T> {
  const result = await db.execute<{ data: unknown }>(query);
  return shape.parse(result.rows[0]?.data);
}

export async function getOverviewStudents(
  scope: Scope,
  campusId?: string,
  db: Executor = getDb(),
): Promise<OverviewStudents> {
  const id = overviewCampusId(scope, campusId);
  return summary(
    db,
    studentsSchema,
    sql`SELECT jsonb_build_object(
    'total', count(*), 'active', count(*) FILTER (WHERE status = 'active'),
    'inactive', count(*) FILTER (WHERE status = 'inactive'), 'invited', count(*) FILTER (WHERE status = 'invited')
  ) AS data FROM student WHERE campus_id = ${id}`,
  );
}

export async function getOverviewProfiles(
  scope: Scope,
  campusId?: string,
  db: Executor = getDb(),
): Promise<OverviewProfiles> {
  const id = overviewCampusId(scope, campusId);
  return summary(
    db,
    profilesSchema,
    sql`SELECT jsonb_build_object(
    'total', count(*), 'complete', count(*) FILTER (WHERE ${profileCompletePredicate(sql`s.id`)}),
    'percent', round(100.0 * count(*) FILTER (WHERE ${profileCompletePredicate(sql`s.id`)}) / nullif(count(*), 0), 1),
    'missingGithub', count(*) FILTER (WHERE length(trim(coalesce(p.github_url, ''))) = 0),
    'missingLinkedin', count(*) FILTER (WHERE length(trim(coalesce(p.linkedin_url, ''))) = 0),
    'missingResume', count(*) FILTER (WHERE length(trim(coalesce(p.resume_url, ''))) = 0),
    'missingLeetcode', count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM external_account a
      WHERE a.student_id = s.id AND a.platform = 'leetcode' AND a.active AND length(trim(a.handle)) > 0))
  ) AS data FROM student s LEFT JOIN student_profile p ON p.student_id = s.id
  WHERE s.campus_id = ${id} AND s.status IN ('active', 'invited')`,
  );
}

export async function getOverviewReadiness(
  scope: Scope,
  campusId?: string,
  db: Executor = getDb(),
): Promise<OverviewReadiness> {
  const id = overviewCampusId(scope, campusId);
  return summary(
    db,
    readinessSchema,
    sql`WITH scoped AS (
    SELECT e.batch_id, b.label, r.total, r.category FROM student s
    JOIN enrolment e ON e.student_id = s.id AND e.is_active JOIN batch b ON b.id = e.batch_id
    LEFT JOIN readiness_score_current r ON r.student_id = s.id
    WHERE s.campus_id = ${id} AND s.status = 'active'
  ), batches AS (
    SELECT batch_id, label, count(*) FILTER (WHERE category = 'Ready') AS ready,
      count(*) FILTER (WHERE category = 'Almost') AS almost,
      count(*) FILTER (WHERE category = 'Needs Work') AS needs_work,
      count(*) FILTER (WHERE category IS NULL) AS unscored FROM scoped GROUP BY batch_id, label
  ) SELECT jsonb_build_object('average', round(avg(total), 1),
    'ready', count(*) FILTER (WHERE category = 'Ready'), 'almost', count(*) FILTER (WHERE category = 'Almost'),
    'needsWork', count(*) FILTER (WHERE category = 'Needs Work'), 'unscored', count(*) FILTER (WHERE category IS NULL),
    'batches', (SELECT coalesce(jsonb_agg(jsonb_build_object('batchId', batch_id, 'label', label,
      'ready', ready, 'almost', almost, 'needsWork', needs_work, 'unscored', unscored) ORDER BY label, batch_id), '[]'::jsonb) FROM batches)
  ) AS data FROM scoped`,
  );
}

export async function getOverviewCoding(
  scope: Scope,
  campusId?: string,
  db: Executor = getDb(),
): Promise<OverviewCoding> {
  const id = overviewCampusId(scope, campusId);
  const visibleMetric = (key: string, expr: SQL): SQL =>
    sql`CASE WHEN ${overviewFieldVisible(scope, "coding_metrics_current", key, sql`s.id`)} THEN ${expr} END`;
  return summary(
    db,
    codingSchema,
    sql`WITH scoped AS (
    SELECT s.id, s.full_name, e.batch_id, b.label FROM student s
    LEFT JOIN enrolment e ON e.student_id = s.id AND e.is_active LEFT JOIN batch b ON b.id = e.batch_id
    WHERE s.campus_id = ${id} AND s.status = 'active'
  ), platforms(platform) AS (VALUES ('github'), ('leetcode'), ('codeforces'), ('codechef'), ('gfg'), ('hackerrank')),
  linked AS (
    SELECT p.platform, count(a.id) AS linked FROM platforms p CROSS JOIN scoped s
    LEFT JOIN external_account a ON a.student_id = s.id AND a.platform::text = p.platform AND a.active
    GROUP BY p.platform
  ), scores AS (
    SELECT a.platform::text AS platform, s.id, s.batch_id, s.label,
      CASE WHEN ${overviewFieldVisible(scope, "student", "fullName", sql`s.id`)} THEN s.full_name END AS name,
      CASE WHEN a.platform = 'leetcode' THEN ${visibleMetric("problemPoints", sql`m.problem_points`)}
        WHEN a.platform IN ('codeforces', 'codechef') THEN ${visibleMetric("rating", sql`m.rating`)}
        WHEN a.platform = 'github' THEN CASE WHEN ${overviewFieldVisible(scope, "oss_metrics_current", "merged", sql`s.id`)} THEN o.merged END
        ELSE ${visibleMetric("solvedTotal", sql`m.solved_total`)} END AS score,
      CASE WHEN a.platform = 'leetcode' THEN ${visibleMetric("rating", sql`m.rating`)}
        WHEN a.platform IN ('codeforces', 'codechef') THEN ${visibleMetric("maxRating", sql`m.max_rating`)} END AS secondary
    FROM scoped s JOIN external_account a ON a.student_id = s.id AND a.active
    LEFT JOIN coding_metrics_current m ON m.student_id = s.id AND m.platform = a.platform
    LEFT JOIN oss_metrics_current o ON o.student_id = s.id WHERE s.batch_id IS NOT NULL
      AND ${overviewFieldVisible(scope, "student", "id", sql`s.id`)}
  ), ranked AS (
    SELECT *, rank() OVER (PARTITION BY platform, batch_id ORDER BY score DESC, secondary DESC NULLS LAST)::int AS rank,
      row_number() OVER (PARTITION BY platform, batch_id ORDER BY score DESC, secondary DESC NULLS LAST, id) AS position
    FROM scores WHERE score IS NOT NULL
  ) SELECT jsonb_build_object('total', (SELECT count(*) FROM scoped),
    'platforms', (SELECT coalesce(jsonb_agg(jsonb_build_object('platform', p.platform, 'linked', coalesce(l.linked, 0),
      'percent', round(100.0 * coalesce(l.linked, 0) / nullif((SELECT count(*) FROM scoped), 0), 1)) ORDER BY p.platform), '[]'::jsonb)
      FROM platforms p LEFT JOIN linked l USING (platform)),
    'leaders', (SELECT coalesce(jsonb_agg(jsonb_build_object('platform', platform, 'batchId', batch_id, 'batchLabel', label,
      'studentId', id, 'name', name, 'rank', rank, 'score', score) ORDER BY platform, label, batch_id, position), '[]'::jsonb)
      FROM ranked WHERE position <= 5)
  ) AS data`,
  );
}

export async function getOverviewOss(
  scope: Scope,
  campusId?: string,
  db: Executor = getDb(),
): Promise<OverviewOss> {
  const id = overviewCampusId(scope, campusId);
  return summary(
    db,
    ossSchema,
    sql`SELECT jsonb_build_object('open', coalesce(sum(m.open), 0),
    'merged', coalesce(sum(m.merged), 0), 'closed', coalesce(sum(m.closed_unmerged), 0),
    'contributors', count(*) FILTER (WHERE m.total_qualifying > 0), 'synced', count(m.student_id),
    'pendingDisqualifications', NULL
  ) AS data FROM student s JOIN enrolment e ON e.student_id = s.id AND e.is_active
  JOIN external_account a ON a.student_id = s.id AND a.platform = 'github' AND a.active
  LEFT JOIN oss_metrics_current m ON m.student_id = s.id WHERE s.campus_id = ${id} AND s.status = 'active'`,
  );
}

export async function getOverviewVerification(
  scope: Scope,
  campusId?: string,
  db: Executor = getDb(),
): Promise<OverviewVerification> {
  const id = overviewCampusId(scope, campusId);
  return summary(
    db,
    verificationSchema,
    sql`WITH pending AS (
    SELECT submitted_at AS at FROM work_item w JOIN student s ON s.id = w.student_id
    WHERE w.campus_id = ${id} AND s.campus_id = ${id} AND w.status IN ('pending', 'correction_pending')
      AND w.deleted_at IS NULL AND w.archived_at IS NULL
    UNION ALL
    SELECT m.created_at FROM manual_stat_submission m JOIN student s ON s.id = m.student_id
    WHERE s.campus_id = ${id} AND m.status = 'pending'
  ) SELECT jsonb_build_object('pending', count(*), 'oldestDays',
    floor(extract(epoch FROM (now() - min(at))) / 86400),
    'olderThanSeven', count(*) FILTER (WHERE at < now() - interval '7 days')) AS data FROM pending`,
  );
}

export async function getOverviewSchedule(
  scope: Scope,
  campusId?: string,
  db: Executor = getDb(),
): Promise<OverviewSchedule> {
  const id = overviewCampusId(scope, campusId);
  return summary(
    db,
    scheduleSchema,
    sql`WITH deadlines AS (
    SELECT o.id, o.title, o.deadline_at AS at FROM opportunity o WHERE o.publish_status = 'published'
      AND o.deadline_at >= now() AND o.deadline_at <= now() + interval '7 days'
      AND ((o.owner_scope = 'campus' AND o.owner_campus_id = ${id}) OR (o.owner_scope = 'global' AND
        (o.targets_all OR EXISTS (SELECT 1 FROM opportunity_target_campus t WHERE t.opportunity_id = o.id AND t.campus_id = ${id}))))
  ), upcoming AS (
    SELECT id, title, starts_at AS at FROM event WHERE campus_id = ${id} AND starts_at >= now()
  ) SELECT jsonb_build_object('deadlines', (SELECT count(*) FROM deadlines), 'events', (SELECT count(*) FROM upcoming),
    'opportunities', (SELECT coalesce(jsonb_agg(d ORDER BY at, id), '[]'::jsonb) FROM (SELECT * FROM deadlines ORDER BY at, id LIMIT 5) d),
    'upcomingEvents', (SELECT coalesce(jsonb_agg(e ORDER BY at, id), '[]'::jsonb) FROM (SELECT * FROM upcoming ORDER BY at, id LIMIT 5) e)
  ) AS data`,
  );
}

export async function getOverviewFollowup(
  scope: Scope,
  campusId?: string,
  db: Executor = getDb(),
): Promise<OverviewFollowup> {
  const id = overviewCampusId(scope, campusId);
  return summary(
    db,
    followupSchema,
    sql`SELECT jsonb_build_object('count', count(*)) AS data
    FROM student s WHERE s.campus_id = ${id} AND ${followupPredicate(scope, sql`s.id`)}`,
  );
}

export async function getOverviewActivity(
  scope: Scope,
  campusId?: string,
  db: Executor = getDb(),
): Promise<OverviewActivity> {
  const id = overviewCampusId(scope, campusId);
  return summary(
    db,
    activitySchema,
    sql`WITH scoped AS (
    SELECT id, at, action, entity_type AS "entityType" FROM audit_log
    WHERE campus_id = ${id} AND at >= now() - interval '30 days'
  ) SELECT jsonb_build_object('count', (SELECT count(*) FROM scoped),
    'recent', (SELECT coalesce(jsonb_agg(a ORDER BY at DESC, id DESC), '[]'::jsonb)
      FROM (SELECT * FROM scoped ORDER BY at DESC, id DESC LIMIT 8) a)) AS data`,
  );
}

export async function getCampusOverview(
  scope: Scope,
  campusId?: string,
  db: Executor = getDb(),
): Promise<CampusOverview> {
  const id = overviewCampusId(scope, campusId);
  const students = await getOverviewStudents(scope, id, db);
  const profiles = await getOverviewProfiles(scope, id, db);
  const readiness = await getOverviewReadiness(scope, id, db);
  const coding = await getOverviewCoding(scope, id, db);
  const oss = await getOverviewOss(scope, id, db);
  const verification = await getOverviewVerification(scope, id, db);
  const schedule = await getOverviewSchedule(scope, id, db);
  const followup = await getOverviewFollowup(scope, id, db);
  const activity = await getOverviewActivity(scope, id, db);
  return {
    campusId: id,
    students,
    profiles,
    readiness,
    coding,
    oss,
    verification,
    schedule,
    followup,
    activity,
  };
}
