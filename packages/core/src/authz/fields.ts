import type { Audience } from "./types";

export type WorkEntityKey =
  | "work_item"
  | "project"
  | "achievement"
  | "certificate"
  | "hackathon_entry"
  | "oss_evidence"
  | "oss_program"
  | "work_review";
export type EntityKey =
  | "student"
  | "student_profile"
  | "external_account"
  | "campus"
  | "academic_session"
  | "program"
  | "batch"
  | "section"
  | "batch_session_year"
  | "enrolment"
  | "role_assignment"
  | "notification"
  | "semester_result"
  | "platform_sync_state"
  | "coding_metrics_current"
  | "coding_metrics_history"
  | "manual_stat_submission"
  | "gh_owner"
  | "gh_repository"
  | "gh_pull_request"
  | "oss_metrics_current"
  | "github_activity_current"
  | "readiness_score_current"
  | "readiness_snapshot"
  | "readiness_snapshot_row"
  | "opportunity"
  | "opportunity_target_campus"
  | "opportunity_bookmark"
  | "club"
  | "club_membership"
  | "event"
  | "practice_category"
  | "practice_topic"
  | "practice_content_version"
  | WorkEntityKey;

/**
 * Non-self audience hierarchy from widest (`anonymous`) to narrowest (`super_admin`).
 * `self` is evaluated separately via `selfVisible` on student-owned entities (plan.md §4.5).
 */
export type FieldAudienceCeiling =
  "anonymous" | "members" | "campus_admin_student" | "campus_admin_staff" | "super_admin";

export type NonAnonymousAudience = Exclude<FieldAudienceCeiling, "anonymous">;

export const NON_ANONYMOUS_AUDIENCES = [
  "members",
  "campus_admin_student",
  "campus_admin_staff",
  "super_admin",
] as const satisfies readonly NonAnonymousAudience[];

export const AUDIENCE_RANK: Readonly<Record<FieldAudienceCeiling, number>> = {
  anonymous: 0,
  members: 1,
  campus_admin_student: 2,
  campus_admin_staff: 3,
  super_admin: 4,
};

export interface FieldDefinition<K extends string = string> {
  readonly key: K;
  readonly entity: EntityKey;
  /** Hard maximum audience: no setting or student opt-in can ever widen past this. */
  readonly maxAudience: FieldAudienceCeiling;
  readonly defaultAudience: FieldAudienceCeiling;
  readonly sensitive: boolean;
  /** Whether the owning student (`self`) may see this field. Ignored for `campus`. */
  readonly selfVisible: boolean;
  readonly studentOptInAudience?: FieldAudienceCeiling;
}

export interface FieldOverrides {
  readonly workStatus?: "draft" | "pending" | "verified" | "rejected" | "correction_pending";
  /** HQ-configured per-field audience overrides from `system_setting` (`privacy.fieldAudience`). */
  readonly hqAudiences?: Readonly<Record<string, FieldAudienceCeiling>>;
  /** Student per-field narrowing/opt-in overrides (`field_visibility_override`). */
  readonly studentAudiences?: Readonly<Record<string, FieldAudienceCeiling>>;
  /** Legacy/unit-test combined overrides map (treated as HQ/effective override when `hqAudiences` is omitted). */
  readonly audiences?: Readonly<Record<string, FieldAudienceCeiling>>;
  /** Student opt-in (`student_profile.shareResumeWithMembers`) widening resume to `members`. */
  readonly shareResumeWithMembers?: boolean;
}

function field<K extends string>(
  entity: EntityKey,
  key: K,
  maxAudience: FieldAudienceCeiling,
  defaultAudience: FieldAudienceCeiling,
  sensitive: boolean,
  selfVisible = true,
  studentOptInAudience?: FieldAudienceCeiling,
): FieldDefinition<K> {
  return {
    entity,
    key,
    maxAudience,
    defaultAudience,
    sensitive,
    selfVisible,
    studentOptInAudience,
  };
}

/**
 * Field registry (plan.md §4.5, §10.4). Every column of the existing entities (`student`,
 * `student_profile`, `external_account`, `campus`) is registered with `maxAudience`,
 * `defaultAudience`, and `sensitive`. Only explicitly public fields, such as campus, event, and
 * practice-category fields, have `anonymous` as their maximum audience. Practice topics remain
 * private until published-only reads are implemented.
 */
const WORK_ENTITIES: ReadonlySet<EntityKey> = new Set([
  "work_item",
  "project",
  "achievement",
  "certificate",
  "hackathon_entry",
  "oss_evidence",
  "oss_program",
  "work_review",
]);

export const FIELD_REGISTRY: Readonly<Record<EntityKey, readonly FieldDefinition[]>> = {
  semester_result: [
    // SGPA is public and comparable: every member, campus managers and HQ may read it.
    ...["semesterNo", "sgpa", "publishedOn"].map((key) =>
      field("semester_result", key, "members", "members", false),
    ),
    ...["id", "studentId", "sessionId", "updatedBy", "createdAt", "updatedAt"].map((key) =>
      field("semester_result", key, "super_admin", "super_admin", true, false),
    ),
  ],
  notification: [
    field("notification", "id", "super_admin", "super_admin", false),
    field("notification", "kind", "super_admin", "super_admin", false),
    field("notification", "payload", "super_admin", "super_admin", true),
    field("notification", "readAt", "super_admin", "super_admin", false),
    field("notification", "createdAt", "super_admin", "super_admin", false),
    field("notification", "userId", "super_admin", "super_admin", true, false),
    field("notification", "eventKey", "super_admin", "super_admin", true, false),
    field("notification", "emailSentAt", "super_admin", "super_admin", false, false),
  ],
  work_item: [
    field("work_item", "id", "members", "members", false, true),
    field("work_item", "studentId", "members", "members", false, true),
    field("work_item", "campusId", "members", "members", false, true),
    field("work_item", "kind", "members", "members", false, true),
    field("work_item", "status", "members", "members", false, true),
    field("work_item", "version", "members", "members", false, true),
    field("work_item", "title", "members", "members", false, true),
    field("work_item", "submittedAt", "members", "members", false, true),
    field("work_item", "verifiedAt", "members", "members", false, true),
    field("work_item", "supersedesId", "members", "members", false, true),
    field("work_item", "deletedAt", "members", "members", false, true),
    field("work_item", "archivedAt", "members", "members", false, true),
    field("work_item", "createdAt", "members", "members", false, true),
    field("work_item", "updatedAt", "members", "members", false, true),
  ],
  project: [
    field("project", "workItemId", "members", "members", false, true),
    field("project", "shortDesc", "members", "members", false, true),
    field("project", "longDesc", "members", "members", false, true),
    field("project", "category", "members", "members", false, true),
    field("project", "role", "members", "members", false, true),
    field("project", "techTags", "members", "members", false, true),
    field("project", "liveUrl", "members", "members", false, true),
    field("project", "repoUrl", "members", "members", false, true),
    field("project", "demoVideoUrl", "members", "members", false, true),
    field("project", "hasRealUsers", "members", "members", false, true),
    field("project", "realUsersEvidence", "members", "members", false, true),
    field("project", "team", "members", "members", false, true),
    field("project", "startedOn", "members", "members", false, true),
    field("project", "completedOn", "members", "members", false, true),
  ],
  achievement: [
    field("achievement", "workItemId", "members", "members", false, true),
    field("achievement", "description", "members", "members", false, true),
    field("achievement", "issuer", "members", "members", false, true),
    field("achievement", "eventName", "members", "members", false, true),
    field("achievement", "achievedOn", "members", "members", false, true),
    field("achievement", "resultRank", "members", "members", false, true),
    field("achievement", "category", "members", "members", false, true),
    field("achievement", "proofUrl", "members", "members", false, true),
    field("achievement", "relatedUrl", "members", "members", false, true),
  ],
  certificate: [
    field("certificate", "workItemId", "members", "members", false, true),
    field("certificate", "issuer", "members", "members", false, true),
    field("certificate", "area", "members", "members", false, true),
    field("certificate", "grade", "members", "members", false, true),
    field("certificate", "issuedOn", "members", "members", false, true),
    field("certificate", "credentialId", "members", "members", false, true),
    field("certificate", "verificationUrl", "members", "members", false, true),
  ],
  hackathon_entry: [
    field("hackathon_entry", "workItemId", "members", "members", false, true),
    field("hackathon_entry", "eventName", "members", "members", false, true),
    field("hackathon_entry", "organiser", "members", "members", false, true),
    field("hackathon_entry", "level", "members", "members", false, true),
    field("hackathon_entry", "result", "members", "members", false, true),
    field("hackathon_entry", "eventDate", "members", "members", false, true),
    field("hackathon_entry", "proofUrl", "members", "members", false, true),
    field("hackathon_entry", "projectWorkItemId", "members", "members", false, true),
  ],
  oss_evidence: [
    field("oss_evidence", "workItemId", "members", "members", false, true),
    field("oss_evidence", "prUrl", "members", "members", false, true),
    field("oss_evidence", "forge", "members", "members", false, true),
    field("oss_evidence", "ghPullRequestId", "members", "members", false, true),
  ],
  oss_program: [
    field("oss_program", "workItemId", "members", "members", false, true),
    field("oss_program", "program", "members", "members", false, true),
    field("oss_program", "year", "members", "members", false, true),
    field("oss_program", "org", "members", "members", false, true),
    field("oss_program", "proofUrl", "members", "members", false, true),
  ],
  work_review: [
    field("work_review", "id", "campus_admin_student", "campus_admin_student", false, true),
    field("work_review", "workItemId", "campus_admin_student", "campus_admin_student", false, true),
    field(
      "work_review",
      "itemVersion",
      "campus_admin_student",
      "campus_admin_student",
      false,
      true,
    ),
    field(
      "work_review",
      "reviewerUserId",
      "campus_admin_student",
      "campus_admin_student",
      false,
      false,
    ),
    field("work_review", "decision", "campus_admin_student", "campus_admin_student", false, true),
    field(
      "work_review",
      "mentorRating",
      "campus_admin_student",
      "campus_admin_student",
      true,
      true,
    ),
    field("work_review", "liveLinkOk", "campus_admin_student", "campus_admin_student", false, true),
    field(
      "work_review",
      "realUsersConfirmed",
      "campus_admin_student",
      "campus_admin_student",
      false,
      true,
    ),
    field(
      "work_review",
      "certificateChecked",
      "campus_admin_student",
      "campus_admin_student",
      false,
      true,
    ),
    field(
      "work_review",
      "studentReason",
      "campus_admin_student",
      "campus_admin_student",
      true,
      true,
    ),
    field(
      "work_review",
      "privateNote",
      "campus_admin_student",
      "campus_admin_student",
      true,
      false,
    ),
    field("work_review", "decidedAt", "campus_admin_student", "campus_admin_student", false, true),
  ],
  campus: [
    field("campus", "id", "anonymous", "anonymous", false, true),
    field("campus", "slug", "anonymous", "anonymous", false, true),
    field("campus", "name", "anonymous", "anonymous", false, true),
    field("campus", "displayLabel", "anonymous", "anonymous", false, true),
    field("campus", "city", "anonymous", "anonymous", false, true),
    field("campus", "state", "anonymous", "anonymous", false, true),
    field("campus", "description", "anonymous", "anonymous", false, true),
    field("campus", "status", "members", "campus_admin_staff", false, false),
    field("campus", "settings", "super_admin", "super_admin", false, false),
    field("campus", "createdAt", "campus_admin_staff", "super_admin", false, false),
    field("campus", "updatedAt", "campus_admin_staff", "super_admin", false, false),
  ],
  student: [
    field("student", "id", "members", "members", false, true),
    field("student", "campusId", "members", "members", false, true),
    field("student", "fullName", "members", "members", false, true),
    field("student", "rollNo", "campus_admin_student", "campus_admin_student", true, true),
    field("student", "officialEmail", "campus_admin_student", "campus_admin_student", true, true),
    // Phone: staff campus admin sees by default; President/VP does not (plan.md §4.5).
    field("student", "phone", "campus_admin_student", "campus_admin_staff", true, true),
    field("student", "status", "campus_admin_student", "campus_admin_student", false, true),
    field("student", "activatedAt", "campus_admin_student", "campus_admin_student", false, true),
    field("student", "userId", "super_admin", "super_admin", false, false),
    field("student", "deactivatedAt", "campus_admin_staff", "campus_admin_staff", false, true),
    field("student", "deactivationReason", "campus_admin_staff", "campus_admin_staff", true, false),
    field("student", "createdAt", "campus_admin_staff", "campus_admin_staff", false, false),
    field("student", "updatedAt", "campus_admin_staff", "campus_admin_staff", false, false),
  ],
  student_profile: [
    field("student_profile", "studentId", "members", "members", false, true),
    field("student_profile", "bio", "members", "members", false, true),
    field("student_profile", "skills", "members", "members", false, true),
    field("student_profile", "interests", "members", "members", false, true),
    field("student_profile", "track", "members", "members", false, true),
    field("student_profile", "githubUrl", "members", "members", false, true),
    field("student_profile", "linkedinUrl", "members", "members", false, true),
    // Resume URL: default hidden from other members, student may opt in to `members` (plan.md §4.5).
    field("student_profile", "resumeUrl", "members", "campus_admin_student", true, true, "members"),
    field("student_profile", "portfolioUrl", "members", "members", false, true),
    field("student_profile", "otherLinks", "members", "members", false, true),
    field(
      "student_profile",
      "shareResumeWithMembers",
      "campus_admin_staff",
      "super_admin",
      false,
      true,
    ),
    field("student_profile", "profileSlug", "members", "members", false, true),
    field(
      "student_profile",
      "profileSlugRegeneratedAt",
      "campus_admin_staff",
      "super_admin",
      false,
      true,
    ),
    field(
      "student_profile",
      "profileCompletedAt",
      "campus_admin_student",
      "campus_admin_student",
      false,
      true,
    ),
    field("student_profile", "createdAt", "campus_admin_staff", "campus_admin_staff", false, false),
    field("student_profile", "updatedAt", "campus_admin_staff", "campus_admin_staff", false, false),
  ],
  external_account: [
    field("external_account", "id", "members", "members", false, true),
    field("external_account", "studentId", "members", "members", false, true),
    field("external_account", "platform", "members", "members", false, true),
    field("external_account", "handle", "members", "members", false, true),
    field("external_account", "handleNormalized", "members", "members", false, true),
    field("external_account", "profileUrl", "members", "members", false, true),
    field(
      "external_account",
      "platformUserId",
      "campus_admin_staff",
      "campus_admin_staff",
      false,
      true,
    ),
    field("external_account", "ownershipVerifiedAt", "members", "members", false, true),
    field("external_account", "active", "members", "members", false, true),
    field(
      "external_account",
      "createdAt",
      "campus_admin_staff",
      "campus_admin_staff",
      false,
      false,
    ),
    field(
      "external_account",
      "updatedAt",
      "campus_admin_staff",
      "campus_admin_staff",
      false,
      false,
    ),
  ],
  academic_session: [
    ...["id", "label", "startsOn", "endsOn", "isCurrent"].map((key) =>
      field("academic_session", key, "members", "members", false, true),
    ),
    ...["createdAt", "updatedAt"].map((key) =>
      field("academic_session", key, "campus_admin_staff", "campus_admin_staff", false, false),
    ),
  ],
  program: [
    ...["id", "code", "name", "durationYears"].map((key) =>
      field("program", key, "members", "members", false, true),
    ),
    ...["createdAt", "updatedAt"].map((key) =>
      field("program", key, "campus_admin_staff", "campus_admin_staff", false, false),
    ),
  ],
  batch: [
    ...["id", "campusId", "programId", "startYear", "endYear", "label", "status"].map((key) =>
      field("batch", key, "members", "members", false, true),
    ),
    ...["createdAt", "updatedAt"].map((key) =>
      field("batch", key, "campus_admin_staff", "campus_admin_staff", false, false),
    ),
  ],
  section: [
    ...["id", "batchId", "code"].map((key) =>
      field("section", key, "members", "members", false, true),
    ),
    ...["createdAt", "updatedAt"].map((key) =>
      field("section", key, "campus_admin_staff", "campus_admin_staff", false, false),
    ),
  ],
  batch_session_year: [
    ...["batchId", "sessionId", "yearOfStudy"].map((key) =>
      field("batch_session_year", key, "members", "members", false, true),
    ),
    ...["createdAt", "updatedAt"].map((key) =>
      field("batch_session_year", key, "campus_admin_staff", "campus_admin_staff", false, false),
    ),
  ],
  enrolment: [
    ...["id", "studentId", "batchId", "sectionId", "isActive"].map((key) =>
      field("enrolment", key, "members", "members", false, true),
    ),
    ...["startsOn", "endsOn", "reason"].map((key) =>
      field("enrolment", key, "campus_admin_student", "campus_admin_student", false, true),
    ),
    ...["createdAt", "updatedAt"].map((key) =>
      field("enrolment", key, "campus_admin_staff", "campus_admin_staff", false, false),
    ),
  ],
  role_assignment: [
    ...["id", "userId", "role", "campusId", "title", "grantedAt"].map((key) =>
      field("role_assignment", key, "campus_admin_student", "campus_admin_staff", false, false),
    ),
    ...["grantedBy", "revokedBy", "revokedAt", "reason", "createdAt", "updatedAt"].map((key) =>
      field("role_assignment", key, "super_admin", "super_admin", true, false),
    ),
  ],
  platform_sync_state: [
    ...["externalAccountId", "status", "lastAttemptAt", "lastSuccessAt"].map((key) =>
      field("platform_sync_state", key, "members", "members", false, true),
    ),
    ...["nextDueAt", "consecutiveFailures", "failureReason", "adapterVersion"].map((key) =>
      field(
        "platform_sync_state",
        key,
        "campus_admin_student",
        "campus_admin_student",
        false,
        true,
      ),
    ),
    ...["createdAt", "updatedAt"].map((key) =>
      field("platform_sync_state", key, "campus_admin_staff", "campus_admin_staff", false, false),
    ),
  ],
  coding_metrics_current: [
    ...[
      "studentId",
      "platform",
      "rating",
      "maxRating",
      "rankTitle",
      "maxRankTitle",
      "lastContestDelta",
      "stars",
      "solvedTotal",
      "solvedEasy",
      "solvedMedium",
      "solvedHard",
      "contestsCount",
      "globalRank",
      "streakCurrent",
      "streakMax",
      "problemPoints",
      "fieldAvailability",
      "source",
      "asOf",
    ].map((key) => field("coding_metrics_current", key, "members", "members", false, true)),
    field(
      "coding_metrics_current",
      "verifiedBy",
      "campus_admin_student",
      "campus_admin_student",
      false,
      true,
    ),
  ],
  coding_metrics_history: [
    ...[
      "id",
      "studentId",
      "platform",
      "rating",
      "maxRating",
      "rankTitle",
      "maxRankTitle",
      "lastContestDelta",
      "stars",
      "solvedTotal",
      "solvedEasy",
      "solvedMedium",
      "solvedHard",
      "contestsCount",
      "globalRank",
      "streakCurrent",
      "streakMax",
      "problemPoints",
      "fieldAvailability",
      "source",
      "asOf",
      "capturedAt",
    ].map((key) => field("coding_metrics_history", key, "members", "members", false, true)),
    field(
      "coding_metrics_history",
      "verifiedBy",
      "campus_admin_student",
      "campus_admin_student",
      false,
      true,
    ),
  ],
  manual_stat_submission: [
    ...[
      "id",
      "studentId",
      "externalAccountId",
      "platform",
      "payload",
      "evidenceUrl",
      "status",
      "reason",
    ].map((key) =>
      field(
        "manual_stat_submission",
        key,
        "campus_admin_student",
        "campus_admin_student",
        false,
        true,
      ),
    ),
    ...["reviewedBy", "reviewedAt", "createdAt", "updatedAt"].map((key) =>
      field(
        "manual_stat_submission",
        key,
        "campus_admin_student",
        "campus_admin_student",
        false,
        false,
      ),
    ),
  ],
  gh_owner: [
    ...["id", "githubId", "login", "type", "htmlUrl"].map((key) =>
      field("gh_owner", key, "members", "members", false, true),
    ),
    ...["createdAt", "updatedAt"].map((key) =>
      field("gh_owner", key, "campus_admin_staff", "campus_admin_staff", false, false),
    ),
  ],
  gh_repository: [
    ...["id", "githubId", "ownerId", "fullName", "isFork", "isPrivate", "htmlUrl"].map((key) =>
      field("gh_repository", key, "members", "members", false, true),
    ),
    ...["createdAt", "updatedAt"].map((key) =>
      field("gh_repository", key, "campus_admin_staff", "campus_admin_staff", false, false),
    ),
  ],
  gh_pull_request: [
    ...[
      "id",
      "githubId",
      "nodeId",
      "repositoryId",
      "externalAccountId",
      "studentId",
      "authorGithubId",
      "authorLogin",
      "authorIsBot",
      "number",
      "title",
      "htmlUrl",
      "state",
      "mergedAt",
      "closedAt",
      "ghCreatedAt",
      "ghUpdatedAt",
      "isDraft",
      "labels",
      "qualifying",
      "lastSyncedAt",
    ].map((key) => field("gh_pull_request", key, "members", "members", false, true)),
    ...["disqualifyReason", "adminReason"].map((key) =>
      field("gh_pull_request", key, "campus_admin_student", "campus_admin_student", false, true),
    ),
    ...["disqualifiedBy", "createdAt", "updatedAt"].map((key) =>
      field("gh_pull_request", key, "campus_admin_staff", "campus_admin_staff", false, false),
    ),
  ],
  oss_metrics_current: [
    ...[
      "studentId",
      "totalQualifying",
      "open",
      "merged",
      "closedUnmerged",
      "reposCount",
      "orgsCount",
      "mergedExternalVerified",
      "lastPrAt",
      "asOf",
    ].map((key) => field("oss_metrics_current", key, "members", "members", false, true)),
  ],
  github_activity_current: [
    ...["studentId", "contributions365d", "restrictedContributions365d", "asOf"].map((key) =>
      field("github_activity_current", key, "members", "members", false, true),
    ),
  ],
  readiness_score_current: [
    ...[
      "studentId",
      "configVersionId",
      "total",
      "academics",
      "dsa",
      "projectsGithub",
      "openSource",
      "hackathons",
      "category",
      "explanation",
      "batchRank",
      "batchSize",
      "computedAt",
    ].map((key) =>
      field(
        "readiness_score_current",
        key,
        "campus_admin_student",
        "campus_admin_student",
        true,
        true,
      ),
    ),
    ...["campusRank", "campusSize"].map((key) =>
      field(
        "readiness_score_current",
        key,
        "campus_admin_student",
        "campus_admin_student",
        true,
        false,
      ),
    ),
    ...["msotRank", "msotSize", "msotYearRank", "inputHash"].map((key) =>
      field("readiness_score_current", key, "super_admin", "super_admin", true, false),
    ),
  ],
  readiness_snapshot: [
    ...["id", "label", "status", "takenAt", "configVersionId", "note"].map((key) =>
      field("readiness_snapshot", key, "campus_admin_student", "campus_admin_student", false, true),
    ),
    ...["takenBy", "hiddenAt", "hiddenBy", "createdAt", "updatedAt"].map((key) =>
      field("readiness_snapshot", key, "super_admin", "super_admin", false, false),
    ),
  ],
  readiness_snapshot_row: [
    ...[
      "snapshotId",
      "studentId",
      "campusId",
      "batchId",
      "sectionId",
      "configVersionId",
      "total",
      "academics",
      "dsa",
      "projectsGithub",
      "openSource",
      "hackathons",
      "category",
      "batchRank",
      "batchSize",
    ].map((key) =>
      field(
        "readiness_snapshot_row",
        key,
        "campus_admin_student",
        "campus_admin_student",
        true,
        true,
      ),
    ),
    ...["campusRank", "campusSize"].map((key) =>
      field(
        "readiness_snapshot_row",
        key,
        "campus_admin_student",
        "campus_admin_student",
        true,
        false,
      ),
    ),
    ...["msotRank", "msotSize", "msotYearRank"].map((key) =>
      field("readiness_snapshot_row", key, "super_admin", "super_admin", true, false),
    ),
  ],
  opportunity: [
    ...[
      "id",
      "category",
      "subcategory",
      "title",
      "organiser",
      "organiserType",
      "editionYear",
      "descriptionMd",
      "applyUrl",
      "sourceUrl",
      "origin",
      "mode",
      "locations",
      "isPaid",
      "compMin",
      "compMax",
      "currency",
      "compPeriod",
      "opensAt",
      "deadlineAt",
      "deadlineTz",
      "startsOn",
      "endsOn",
      "publishStatus",
      "lifecycleStatus",
      "eligYears",
      "eligDegrees",
      "eligBranches",
      "eligMinAge",
      "eligMaxAge",
      "eligGender",
      "eligGenderNote",
      "eligRegions",
      "experienceLevel",
      "skills",
      "requiredDocuments",
      "eligibilityNotes",
      "contact",
      "bannerUrl",
      "ownerScope",
      "ownerCampusId",
      "targetsAll",
    ].map((key) => field("opportunity", key, "members", "members", false, true)),
    ...[
      "sourceId",
      "sourceExternalId",
      "needsReview",
      "dedupeKey",
      "sourceVerifiedAt",
      "lastCheckedAt",
      "searchVector",
      "createdBy",
      "updatedBy",
      "createdAt",
      "updatedAt",
    ].map((key) =>
      field("opportunity", key, "campus_admin_student", "campus_admin_student", false, false),
    ),
  ],
  opportunity_target_campus: [
    ...["opportunityId", "campusId"].map((key) =>
      field("opportunity_target_campus", key, "members", "members", false, true),
    ),
  ],
  opportunity_bookmark: [
    ...["studentId", "opportunityId"].map((key) =>
      field("opportunity_bookmark", key, "super_admin", "super_admin", true, true),
    ),
  ],
  club: [
    ...[
      "id",
      "campusId",
      "slug",
      "name",
      "category",
      "description",
      "logoUrl",
      "leadStudentId",
      "mentors",
    ].map((key) => field("club", key, "members", "members", false, true)),
    ...["createdBy", "updatedBy", "createdAt", "updatedAt"].map((key) =>
      field("club", key, "campus_admin_student", "campus_admin_student", false, false),
    ),
  ],
  club_membership: [
    ...["clubId", "studentId", "role", "joinedAt"].map((key) =>
      field("club_membership", key, "members", "members", false, true),
    ),
  ],
  event: [
    // Public event fields (CR-16 / OQ-28; speakerName is additionally consent-gated at runtime).
    ...[
      "slug",
      "title",
      "descriptionMd",
      "posterUrl",
      "registrationUrl",
      "startsAt",
      "endsAt",
      "category",
      "speakerName",
    ].map((key) => field("event", key, "anonymous", "anonymous", false, true)),
    ...["id", "campusId", "clubId", "visibility"].map((key) =>
      field("event", key, "members", "members", false, true),
    ),
    ...["speakerConsent", "createdBy", "updatedBy", "createdAt", "updatedAt"].map((key) =>
      field("event", key, "campus_admin_student", "campus_admin_student", false, false),
    ),
  ],
  practice_category: [
    ...["id", "slug", "title", "displayOrder", "parentId"].map((key) =>
      field("practice_category", key, "anonymous", "anonymous", false),
    ),
    ...["createdAt", "updatedAt"].map((key) =>
      field("practice_category", key, "super_admin", "super_admin", false, false),
    ),
  ],
  practice_topic: [
    ...["id", "slug", "categoryId", "title", "summary", "bodyMd", "difficulty", "tags"].map((key) =>
      field("practice_topic", key, "super_admin", "super_admin", false, false),
    ),
    ...[
      "status",
      "licence",
      "sourceNote",
      "ownerReviewedAt",
      "ownerReviewedBy",
      "publishedVersionId",
      "createdAt",
      "updatedAt",
    ].map((key) => field("practice_topic", key, "super_admin", "super_admin", true, false)),
  ],
  practice_content_version: [
    ...["id", "entityType", "entityId", "version", "body", "authorId", "createdAt"].map((key) =>
      field("practice_content_version", key, "super_admin", "super_admin", true, false),
    ),
  ],
};

export function clampAudienceToMax(
  requested: FieldAudienceCeiling,
  maxAudience: FieldAudienceCeiling,
): FieldAudienceCeiling {
  return AUDIENCE_RANK[requested] < AUDIENCE_RANK[maxAudience] ? maxAudience : requested;
}

const REGISTRY_BY_KEY = new Map<string, FieldDefinition>(
  Object.values(FIELD_REGISTRY)
    .flat()
    .map((def) => [`${def.entity}.${def.key}`, def]),
);

/** Return every registered field definition in deterministic entity/key order. */
export function allRegisteredFields(): readonly FieldDefinition[] {
  return Object.values(FIELD_REGISTRY).flat();
}

/** Look up a single registered field by `"<entity>.<key>"`. */
export function getRegisteredField(fullKey: string): FieldDefinition | undefined {
  return REGISTRY_BY_KEY.get(fullKey);
}

/**
 * Validate a map of HQ privacy audience overrides (`privacy.fieldAudience`):
 * - every key must be a registered field whose `maxAudience !== "anonymous"`;
 * - `anonymous` is never accepted;
 * - requested audience must be no wider than `def.maxAudience`.
 */
export function validatePrivacyFieldAudiences(
  input: Readonly<Record<string, unknown>>,
):
  | { ok: true; value: Record<string, NonAnonymousAudience> }
  | { ok: false; issues: Array<{ path: string; message: string }> } {
  const issues: Array<{ path: string; message: string }> = [];
  const normalized: Record<string, NonAnonymousAudience> = {};

  for (const [fullKey, rawAudience] of Object.entries(input)) {
    const def = REGISTRY_BY_KEY.get(fullKey);
    if (!def) {
      issues.push({ path: fullKey, message: `Unknown field key: ${fullKey}.` });
      continue;
    }
    if (def.maxAudience === "anonymous") {
      issues.push({
        path: fullKey,
        message: `${fullKey} is a fixed public field and cannot be modified here.`,
      });
      continue;
    }
    if (
      typeof rawAudience !== "string" ||
      !(NON_ANONYMOUS_AUDIENCES as readonly string[]).includes(rawAudience)
    ) {
      issues.push({
        path: fullKey,
        message: `${fullKey} cannot be set to "${String(rawAudience)}".`,
      });
      continue;
    }
    const requested = rawAudience as NonAnonymousAudience;
    if (AUDIENCE_RANK[requested] < AUDIENCE_RANK[def.maxAudience]) {
      issues.push({
        path: fullKey,
        message: `${fullKey} cannot be widened past ${def.maxAudience}.`,
      });
      continue;
    }
    if (requested !== def.defaultAudience) {
      normalized[fullKey] = requested;
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, value: normalized };
}

/**
 * Effective audience threshold for `def`:
 * `min(HQ setting, registry maximum)` adjusted by allowed student opt-ins (and student narrowing).
 * Remember: wider audience = lower `AUDIENCE_RANK`, narrower audience = higher `AUDIENCE_RANK`.
 */
export function effectiveThreshold(
  def: FieldDefinition,
  overrides?: FieldOverrides,
): FieldAudienceCeiling {
  const fullKey = `${def.entity}.${def.key}`;
  const hqRaw =
    overrides?.hqAudiences?.[fullKey] ??
    overrides?.audiences?.[fullKey] ??
    overrides?.audiences?.[def.key] ??
    def.defaultAudience;
  const hqEffective = clampAudienceToMax(hqRaw, def.maxAudience);

  // If HQ narrowed the field strictly beyond its default, student opt-ins cannot widen it back.
  const hqNarrowedPastDefault = AUDIENCE_RANK[hqEffective] > AUDIENCE_RANK[def.defaultAudience];
  let threshold: FieldAudienceCeiling = hqEffective;

  const studentOverride = overrides?.studentAudiences?.[fullKey];
  if (studentOverride) {
    if (
      def.studentOptInAudience &&
      studentOverride === def.studentOptInAudience &&
      !hqNarrowedPastDefault
    ) {
      threshold = clampAudienceToMax(def.studentOptInAudience, def.maxAudience);
    } else if (AUDIENCE_RANK[studentOverride] > AUDIENCE_RANK[hqEffective]) {
      threshold = clampAudienceToMax(studentOverride, def.maxAudience);
    }
  } else if (
    !overrides?.audiences?.[fullKey] &&
    !overrides?.audiences?.[def.key] &&
    !hqNarrowedPastDefault &&
    def.entity === "student_profile" &&
    def.key === "resumeUrl" &&
    overrides?.shareResumeWithMembers === true
  ) {
    threshold = clampAudienceToMax("members", def.maxAudience);
  }

  return clampAudienceToMax(threshold, def.maxAudience);
}

/** Check whether a single registered field is visible to `audience`. */
export function isFieldAllowed(
  def: FieldDefinition,
  audience: Audience,
  overrides?: FieldOverrides,
): boolean {
  if (
    audience === "members" &&
    WORK_ENTITIES.has(def.entity) &&
    overrides?.workStatus !== "verified"
  )
    return false;
  if (audience === "anonymous") {
    return def.maxAudience === "anonymous" && effectiveThreshold(def, overrides) === "anonymous";
  }
  if (audience === "self") {
    if (def.entity === "campus") {
      return AUDIENCE_RANK.members >= AUDIENCE_RANK[effectiveThreshold(def, overrides)];
    }
    return def.selfVisible;
  }
  const threshold = effectiveThreshold(def, overrides);
  return AUDIENCE_RANK[audience] >= AUDIENCE_RANK[threshold];
}

/** Return the allowlisted field keys for `(entity, audience)`. */
export function allowedKeysFor(
  entity: EntityKey,
  audience: Audience,
  overrides?: FieldOverrides,
): readonly string[] {
  return FIELD_REGISTRY[entity]
    .filter((def) => isFieldAllowed(def, audience, overrides))
    .map((def) => def.key);
}

/**
 * Project a row onto the explicit allowlist for `(entity, audience)`. Any key not registered and
 * permitted for `audience` is omitted.
 */
export function project<T extends Record<string, unknown>>(
  row: T,
  entity: EntityKey,
  audience: Audience,
  overrides?: FieldOverrides,
): Partial<T> {
  const allowed = allowedKeysFor(entity, audience, overrides);
  const projected: Record<string, unknown> = {};
  for (const key of allowed) {
    if (Object.hasOwn(row, key) && row[key] !== undefined) {
      projected[key] = row[key];
    }
  }
  return projected as Partial<T>;
}
