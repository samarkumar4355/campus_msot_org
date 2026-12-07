import { pgEnum } from "drizzle-orm/pg-core";

// Enum values follow plan.md §9.3–§9.5. Adding a value later is a cheap, backward-compatible
// migration (ALTER TYPE … ADD VALUE); removing one needs expand → migrate → contract.

export const campusStatus = pgEnum("campus_status", ["active", "inactive", "archived"]);

/** plan.md §9.3 names `batch.status` without values; these mirror the batch lifecycle. */
export const batchStatus = pgEnum("batch_status", ["active", "graduated", "archived"]);

export const emailDomainKind = pgEnum("email_domain_kind", ["student", "staff"]);

export const studentStatus = pgEnum("student_status", [
  "invited",
  "active",
  "inactive",
  "graduated",
  "transferred",
]);

export const enrolmentReason = pgEnum("enrolment_reason", [
  "admission",
  "section_change",
  "transfer",
  "repeat",
]);

/**
 * Audience a student may narrow a field to (plan.md §4.5 hard maximums; the student always sees
 * their own data). Wider → narrower: members ⊃ campus_admin ⊃ super_admin. Never `anonymous`.
 */
export const fieldAudience = pgEnum("field_audience", ["members", "campus_admin", "super_admin"]);

/** plan.md §9.4 `user.status`. A disabled user cannot start a session (packages/core/auth). */
export const userStatus = pgEnum("user_status", ["active", "disabled"]);

/** Additive grants (plan.md §4.2). The student capability is implicit (a linked `student` row). */
export const grantRole = pgEnum("grant_role", ["campus_admin", "super_admin", "content_editor"]);

/** Campus-admin titles (plan.md §4.2). Only campus_admin grants carry one. */
export const adminTitle = pgEnum("admin_title", [
  "campus_manager",
  "faculty_coordinator",
  "president",
  "vice_president",
  "other",
]);

/** What a single-use emailed or printed link is for (plan.md §6.2, §10.1 items 5–6). */
export const activationTokenPurpose = pgEnum("activation_token_purpose", [
  "student_activation",
  "staff_invite",
  "set_password",
]);

export const externalPlatform = pgEnum("external_platform", [
  "github",
  "leetcode",
  "codeforces",
  "codechef",
  "gfg",
  "hackerrank",
]);

// "assessments" stays in the Postgres enum only so old import_job rows still read; no new jobs use it.
export const importJobKind = pgEnum("import_job_kind", ["students", "academics", "assessments"]);

export const importJobStatus = pgEnum("import_job_status", [
  "validated",
  "confirmed",
  "applied",
  "failed",
  "expired",
  "cancelled",
]);

export const importRowAction = pgEnum("import_row_action", [
  "create",
  "update",
  "unchanged",
  "reject",
]);

export const practiceContentStatus = pgEnum("practice_content_status", [
  "draft",
  "in_review",
  "published",
]);

export const practiceContentLicence = pgEnum("practice_content_licence", [
  "original",
  "cc-by",
  "licensed",
  "other",
]);

/** plan.md §9.5 `platform_sync_state.status` / §12.6 data states (`not_linked` = no account row). */
export const syncStatus = pgEnum("sync_status", [
  "pending_first_sync",
  "ok",
  "stale",
  "fetch_failed",
  "not_found",
  "private",
  "not_available",
  "manual_pending",
  "manual_verified",
]);

/** plan.md §9.5 `coding_metrics_current.source`. */
export const metricsSource = pgEnum("metrics_source", ["api", "manual"]);

export const manualStatSubmissionStatus = pgEnum("manual_stat_submission_status", [
  "pending",
  "verified",
  "rejected",
]);
