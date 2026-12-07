import { sql, type SQL } from "drizzle-orm";

import { allowedKeysFor, type EntityKey, type Scope } from "../authz";
import { SETTINGS } from "../settings";

// Owner-approved in Prompt 21.2; this does not change readiness scoring.

export function overviewFieldVisible(
  scope: Scope,
  entity: EntityKey,
  key: string,
  studentId: SQL,
): SQL {
  if (!allowedKeysFor(entity, scope.audience).includes(key)) return sql`false`;
  if (scope.audience === "super_admin") return sql`true`;
  const forbidden =
    scope.audience === "campus_admin_student"
      ? sql`('campus_admin_staff', 'super_admin')`
      : sql`('super_admin')`;
  const field = `${entity}.${key}`;
  return sql`(
    coalesce((SELECT value ->> ${field} FROM system_setting WHERE key = 'privacy.fieldAudience'), '') NOT IN ${forbidden}
    AND NOT EXISTS (SELECT 1 FROM field_visibility_override v
      WHERE v.student_id = ${studentId} AND v.field_key = ${field} AND v.audience = 'super_admin')
  )`;
}

export function profileCompletePredicate(studentId: SQL): SQL {
  return sql`EXISTS (
    SELECT 1 FROM student p_student
    JOIN student_profile p ON p.student_id = p_student.id
    JOIN enrolment e ON e.student_id = p_student.id AND e.is_active
    JOIN external_account a ON a.student_id = p_student.id AND a.platform = 'leetcode' AND a.active
    WHERE p_student.id = ${studentId}
      AND length(trim(p_student.full_name)) > 0 AND length(trim(p_student.official_email::text)) > 0
      AND length(trim(p_student.roll_no::text)) > 0
      AND length(trim(coalesce(p.github_url, ''))) > 0
      AND length(trim(coalesce(p.linkedin_url, ''))) > 0
      AND length(trim(coalesce(p.resume_url, ''))) > 0
      AND length(trim(a.handle)) > 0
  )`;
}

/** The count, roster drill-down, full list and CSV all use these same reason branches. */
export function followupReasonRows(scope: Scope, studentId: SQL): SQL {
  const defaults = SETTINGS["sync.stalenessThresholds"].default;
  return sql`
    SELECT 'incomplete_profile'::text AS code, 'Required profile fields'::text AS detail,
      'Complete the missing profile fields and required links.'::text AS "nextStep"
      WHERE NOT ${profileCompletePredicate(studentId)}
    UNION ALL
    SELECT 'no_coding_handle', 'Coding accounts', 'Link a coding platform handle.'
      WHERE NOT EXISTS (SELECT 1 FROM external_account a WHERE a.student_id = ${studentId} AND a.active
        AND a.platform IN ('leetcode', 'codeforces', 'codechef', 'gfg', 'hackerrank') AND length(trim(a.handle)) > 0)
    UNION ALL
    SELECT 'inactive_30_days', 'No activity in 30 days', 'Contact the student and agree a next activity.'
      FROM student f WHERE f.id = ${studentId} AND greatest(f.created_at,
        (SELECT last_activity_at FROM "user" WHERE id = f.user_id),
        (SELECT max(at) FROM audit_log WHERE actor_user_id = f.user_id),
        (SELECT max(last_active_at) FROM session WHERE user_id = f.user_id),
        (SELECT max(submitted_at) FROM work_item WHERE student_id = f.id AND deleted_at IS NULL),
        (SELECT max(gh_created_at) FROM gh_pull_request WHERE student_id = f.id)
      ) < now() - interval '30 days'
    UNION ALL
    SELECT CASE WHEN ps.status IN ('fetch_failed', 'not_found') THEN 'failed_sync' ELSE 'stale_sync' END,
      a.platform::text, CASE WHEN ps.status IN ('fetch_failed', 'not_found')
        THEN 'Check the account handle and retry its sync.' ELSE 'Refresh the platform data or submit current statistics.' END
      FROM external_account a
        LEFT JOIN platform_sync_state ps ON ps.external_account_id = a.id
        LEFT JOIN coding_metrics_current m ON m.student_id = a.student_id AND m.platform = a.platform
        WHERE a.student_id = ${studentId} AND a.active AND (
          ps.status IN ('stale', 'fetch_failed', 'not_found')
          OR (a.platform IN ('github', 'codeforces') AND coalesce(ps.last_success_at, a.created_at) < now() -
            make_interval(hours => coalesce((SELECT (value ->> 'apiHours')::int FROM system_setting
              WHERE key = 'sync.stalenessThresholds'), ${defaults.apiHours})))
          OR (a.platform IN ('leetcode', 'codechef', 'gfg') AND m.as_of < now() -
            make_interval(days => coalesce((SELECT (value ->> 'manualDays')::int FROM system_setting
              WHERE key = 'sync.stalenessThresholds'), ${defaults.manualDays})))
        )
  `;
}

export function followupPredicate(scope: Scope, studentId: SQL): SQL {
  return sql`EXISTS (SELECT 1 FROM student candidate WHERE candidate.id = ${studentId}
    AND candidate.status IN ('active', 'invited') AND EXISTS (${followupReasonRows(scope, sql`candidate.id`)}))`;
}
