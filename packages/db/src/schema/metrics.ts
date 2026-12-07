// plan.md §9.5: `platform_sync_state`, `coding_metrics_current`, `coding_metrics_history`, plus the
// adapter health flag (plan.md §12.7 canary → `degraded`). Phase 11, Prompt 11.3.
import { sql } from "drizzle-orm";
import {
  boolean,
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps, timestamptz } from "./columns";
import { externalPlatform, manualStatSubmissionStatus, metricsSource, syncStatus } from "./enums";
import { externalAccount } from "./platforms";
import { student } from "./students";

const ADAPTER_FAILURE_CODES = sql.raw(
  "('not_found', 'rate_limited', 'upstream_error', 'blocked', 'schema_changed')",
);

/** Sync state of one linked account (plan.md §12.6). Deleting the account row is never needed. */
export const platformSyncState = pgTable(
  "platform_sync_state",
  {
    externalAccountId: uuid("external_account_id")
      .primaryKey()
      .references(() => externalAccount.id),
    status: syncStatus("status").notNull().default("pending_first_sync"),
    lastAttemptAt: timestamptz("last_attempt_at"),
    lastSuccessAt: timestamptz("last_success_at"),
    nextDueAt: timestamptz("next_due_at"),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    /** An adapter error code, never raw upstream text. */
    failureReason: text("failure_reason"),
    adapterVersion: text("adapter_version"),
    ...timestamps(),
  },
  (t) => [
    index("platform_sync_state_status_idx").on(t.status),
    index("platform_sync_state_next_due_at_idx").on(t.nextDueAt),
    check("platform_sync_state_failures_check", sql`${t.consecutiveFailures} >= 0`),
    check(
      "platform_sync_state_failure_reason_check",
      sql`${t.failureReason} IS NULL OR ${t.failureReason} IN ${ADAPTER_FAILURE_CODES}`,
    ),
  ],
);

/**
 * Metric columns shared by current and history (plan.md §9.5). Every metric is nullable:
 * NULL means "not available", which is different from 0 (plan.md §12.6).
 */
const metricColumns = () => ({
  studentId: uuid("student_id")
    .notNull()
    .references(() => student.id),
  platform: externalPlatform("platform").notNull(),
  rating: integer("rating"),
  maxRating: integer("max_rating"),
  rankTitle: text("rank_title"),
  maxRankTitle: text("max_rank_title"),
  lastContestDelta: integer("last_contest_delta"),
  stars: smallint("stars"),
  solvedTotal: integer("solved_total"),
  solvedEasy: integer("solved_easy"),
  solvedMedium: integer("solved_medium"),
  solvedHard: integer("solved_hard"),
  contestsCount: integer("contests_count"),
  globalRank: integer("global_rank"),
  streakCurrent: integer("streak_current"),
  streakMax: integer("streak_max"),
  /** Derived (LeetCode: Easy × 1 + Medium × 2 + Hard × 3); NULL unless all inputs are known. */
  problemPoints: integer("problem_points"),
  /** Per field: `ok`, `not_available` or `private`. */
  fieldAvailability: jsonb("field_availability")
    .$type<Record<string, "ok" | "not_available" | "private">>()
    .notNull()
    .default({}),
  source: metricsSource("source").notNull(),
  verifiedBy: uuid("verified_by").references(() => user.id),
  asOf: timestamptz("as_of").notNull(),
});

function metricChecks(
  name: string,
  t: {
    stars: unknown;
    solvedTotal: unknown;
    solvedEasy: unknown;
    solvedMedium: unknown;
    solvedHard: unknown;
    contestsCount: unknown;
    globalRank: unknown;
    streakCurrent: unknown;
    streakMax: unknown;
    problemPoints: unknown;
    source: unknown;
    verifiedBy: unknown;
    fieldAvailability: unknown;
  },
) {
  const nonNegative = [
    "solvedTotal",
    "solvedEasy",
    "solvedMedium",
    "solvedHard",
    "contestsCount",
    "streakCurrent",
    "streakMax",
    "problemPoints",
  ] as const;
  return [
    ...nonNegative.map((key) =>
      check(
        `${name}_${key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}_check`,
        sql`${t[key]} IS NULL OR ${t[key]} >= 0`,
      ),
    ),
    check(`${name}_stars_check`, sql`${t.stars} IS NULL OR ${t.stars} BETWEEN 0 AND 7`),
    check(`${name}_global_rank_check`, sql`${t.globalRank} IS NULL OR ${t.globalRank} >= 1`),
    // An API row is never "verified by" a person.
    check(`${name}_verified_by_check`, sql`${t.source} = 'manual' OR ${t.verifiedBy} IS NULL`),
    check(`${name}_field_availability_check`, sql`jsonb_typeof(${t.fieldAvailability}) = 'object'`),
  ];
}

export const codingMetricsCurrent = pgTable("coding_metrics_current", metricColumns(), (t) => [
  primaryKey({ name: "coding_metrics_current_pkey", columns: [t.studentId, t.platform] }),
  index("coding_metrics_current_rating_idx").on(t.platform, t.rating.desc()),
  index("coding_metrics_current_problem_points_idx").on(t.platform, t.problemPoints.desc()),
  index("coding_metrics_current_solved_total_idx").on(t.platform, t.solvedTotal.desc()),
  ...metricChecks("coding_metrics_current", t),
]);

/** Weekly snapshots for trends (plan.md §9.5), plus the final values of a replaced handle (§12.7). */
export const codingMetricsHistory = pgTable(
  "coding_metrics_history",
  {
    id: idColumn(),
    ...metricColumns(),
    capturedAt: timestamptz("captured_at").notNull(),
  },
  (t) => [
    uniqueIndex("coding_metrics_history_weekly_key").on(t.studentId, t.platform, t.capturedAt),
    index("coding_metrics_history_student_platform_idx").on(
      t.studentId,
      t.platform,
      t.capturedAt.desc(),
    ),
    ...metricChecks("coding_metrics_history", t),
  ],
);

export type ManualStatPayload =
  | {
      platform: "leetcode";
      easy: number;
      medium: number;
      hard: number;
      contestRating?: number;
      contestsAttended?: number;
      badge?: string;
    }
  | {
      platform: "codechef";
      rating: number;
      highest: number;
      contests: number;
      solved: number;
      stars: number;
    }
  | { platform: "gfg"; solved: number };

/** Student-reported metrics awaiting a campus-scoped decision (plan.md §9.5, §12.4–12.6). */
export const manualStatSubmission = pgTable(
  "manual_stat_submission",
  {
    id: idColumn(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id),
    externalAccountId: uuid("external_account_id")
      .notNull()
      .references(() => externalAccount.id),
    platform: externalPlatform("platform").notNull(),
    payload: jsonb("payload").$type<ManualStatPayload>().notNull(),
    evidenceUrl: text("evidence_url").notNull(),
    status: manualStatSubmissionStatus("status").notNull().default("pending"),
    reviewedBy: uuid("reviewed_by").references(() => user.id),
    reviewedAt: timestamptz("reviewed_at"),
    reason: text("reason"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("manual_stat_submission_pending_student_platform_idx")
      .on(t.studentId, t.platform)
      .where(sql`${t.status} = 'pending'`),
    index("manual_stat_submission_queue_idx").on(t.status, t.createdAt),
    index("manual_stat_submission_account_idx").on(t.externalAccountId),
    check(
      "manual_stat_submission_platform_check",
      sql`${t.platform} IN ('leetcode', 'codechef', 'gfg')`,
    ),
    check(
      "manual_stat_submission_payload_check",
      sql`jsonb_typeof(${t.payload}) = 'object' AND ${t.payload}->>'platform' = ${t.platform}::text`,
    ),
    check(
      "manual_stat_submission_evidence_url_check",
      sql`${t.evidenceUrl} ~ '^https://' AND char_length(${t.evidenceUrl}) <= 2048`,
    ),
    check(
      "manual_stat_submission_review_check",
      sql`(${t.status} = 'pending' AND ${t.reviewedBy} IS NULL AND ${t.reviewedAt} IS NULL AND ${t.reason} IS NULL) OR (${t.status} = 'verified' AND ${t.reviewedBy} IS NOT NULL AND ${t.reviewedAt} IS NOT NULL) OR (${t.status} = 'rejected' AND ${t.reviewedBy} IS NOT NULL AND ${t.reviewedAt} IS NOT NULL AND char_length(${t.reason}) BETWEEN 1 AND 1000)`,
    ),
  ],
);

/**
 * Health of one adapter (plan.md §12.7): the daily canary sets `degraded` on failure and clears it
 * on the next success. Shown on `/hq/jobs`.
 */
export const adapterHealth = pgTable(
  "adapter_health",
  {
    platform: externalPlatform("platform").primaryKey(),
    degraded: boolean("degraded").notNull().default(false),
    lastCanaryAt: timestamptz("last_canary_at"),
    lastCanaryOkAt: timestamptz("last_canary_ok_at"),
    /** A canary failure code (`not_found`, `blocked`, `unexpected_shape`, …), never upstream text. */
    failureReason: text("failure_reason"),
    ...timestamps(),
  },
  (t) => [
    check(
      "adapter_health_failure_reason_check",
      sql`${t.failureReason} IS NULL OR ${t.failureReason} IN ('not_found', 'rate_limited', 'upstream_error', 'blocked', 'schema_changed', 'unexpected_shape', 'timeout', 'exception')`,
    ),
    check(
      "adapter_health_degraded_reason_check",
      sql`NOT ${t.degraded} OR ${t.failureReason} IS NOT NULL`,
    ),
  ],
);

export const codeforcesCursor = pgTable("codeforces_cursor", {
  externalAccountId: uuid("external_account_id")
    .primaryKey()
    .references(() => externalAccount.id),
  lastSubmissionId: bigint("last_submission_id", { mode: "number" }),
  acceptedProblems: jsonb("accepted_problems").$type<string[]>().notNull().default([]),
});

export const providerRequestClock = pgTable("provider_request_clock", {
  provider: text("provider").primaryKey(),
  lastStartedAt: timestamptz("last_started_at").notNull(),
});
