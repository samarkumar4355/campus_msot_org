// plan.md §9.11 & §10.1 item 8: `audit_log`, `rate_limit_bucket`, and `import_job` / `import_job_row`.
// Export and notification tables arrive with their phases.
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps, timestamptz } from "./columns";
import { importJobKind, importJobStatus, importRowAction } from "./enums";
import { student } from "./students";
import { campus } from "./tenancy";

/**
 * Append-only audit trail (SEC-04). The runtime role `campus_app` has INSERT and SELECT only;
 * UPDATE and DELETE are revoked in migration 0002.
 *
 * Deliberately without foreign keys: audit rows must outlive the rows they describe (users purged
 * by retention, plan.md §10.6). `at` is the creation time; there is no `updated_at` because rows
 * never change.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: idColumn(),
    at: timestamptz("at").notNull().defaultNow(),
    actorUserId: uuid("actor_user_id"),
    actorRoles: text("actor_roles")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    campusId: uuid("campus_id"),
    /** e.g. "student.update", "authz.denied", "settings.update". */
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    /** Text, because not every entity has a uuid (e.g. a setting key). */
    entityId: text("entity_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    /** Filters, row counts and other context. */
    meta: jsonb("meta"),
    ipHash: text("ip_hash"),
    userAgent: text("user_agent"),
    requestId: text("request_id"),
  },
  (t) => [
    index("audit_log_campus_id_at_idx").on(t.campusId, t.at.desc()),
    index("audit_log_entity_idx").on(t.entityType, t.entityId),
  ],
);

/**
 * Shared fixed-window rate-limit counters (plan.md §10.1 item 8). Keyed by `(key, window_start)`
 * so concurrent requests across multiple app instances increment atomically via ON CONFLICT.
 * Callers hash emails and IP addresses before building `key`.
 */
export const rateLimitBucket = pgTable(
  "rate_limit_bucket",
  {
    key: text("key").notNull(),
    windowStart: timestamptz("window_start").notNull(),
    count: integer("count").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.key, t.windowStart], name: "rate_limit_bucket_pkey" }),
    index("rate_limit_bucket_expires_at_idx").on(t.expiresAt),
    check("rate_limit_bucket_count_check", sql`${t.count} >= 1`),
    check("rate_limit_bucket_window_check", sql`${t.expiresAt} > ${t.windowStart}`),
    check("rate_limit_bucket_key_length_check", sql`char_length(${t.key}) BETWEEN 1 AND 256`),
  ],
);

export interface ImportJobSummaryJson {
  readonly totalRows: number;
  readonly createCount: number;
  readonly updateCount: number;
  readonly unchangedCount: number;
  readonly rejectCount: number;
  readonly headers: readonly string[];
  readonly appliedAt?: string;
  readonly activationEmailsSent?: number;
  readonly activationEmailsFailed?: number;
}

export interface ImportJobRowErrorJson {
  readonly field?: string;
  readonly code: string;
  readonly message: string;
}

export interface ImportJobRowDiffJson {
  readonly field: string;
  readonly label: string;
  readonly kind: "set" | "change" | "clear";
  readonly before: string | null;
  readonly after: string | null;
}

/**
 * Bulk CSV import jobs (plan.md §9.11, §14.1). Raw files are NEVER persisted — only the SHA-256
 * digest and parsed row representations are stored, with a 30-day retention timestamp (`retain_until`).
 */
export const importJob = pgTable(
  "import_job",
  {
    id: idColumn(),
    kind: importJobKind("kind").notNull(),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campus.id),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    fileName: text("file_name").notNull(),
    fileSha256: text("file_sha256").notNull(),
    context: jsonb("context").$type<Record<string, unknown>>().notNull().default({}),
    status: importJobStatus("status").notNull().default("validated"),
    summary: jsonb("summary").$type<Partial<ImportJobSummaryJson>>().notNull().default({}),
    failureReason: text("failure_reason"),
    confirmedAt: timestamptz("confirmed_at"),
    appliedAt: timestamptz("applied_at"),
    expiresAt: timestamptz("expires_at").notNull(),
    retainUntil: timestamptz("retain_until").notNull(),
    ...timestamps(),
  },
  (t) => [
    index("import_job_campus_created_at_idx").on(t.campusId, t.createdAt.desc()),
    index("import_job_created_by_idx").on(t.createdBy),
    index("import_job_retain_until_idx").on(t.retainUntil),
    check("import_job_file_name_length_check", sql`char_length(${t.fileName}) BETWEEN 1 AND 255`),
    check("import_job_file_sha256_format_check", sql`${t.fileSha256} ~ '^[0-9a-f]{64}$'`),
    check("import_job_summary_object_check", sql`jsonb_typeof(${t.summary}) = 'object'`),
    check("import_job_expires_at_check", sql`${t.expiresAt} > ${t.createdAt}`),
    check("import_job_retain_until_check", sql`${t.retainUntil} > ${t.createdAt}`),
  ],
);

/**
 * Parsed rows for an {@link importJob} (plan.md §9.11). Stores row-level action, errors, parsed
 * payload, and preview diff; purged alongside the parent job after 30 days.
 */
export const importJobRow = pgTable(
  "import_job_row",
  {
    id: idColumn(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => importJob.id, { onDelete: "cascade" }),
    rowNo: integer("row_no").notNull(),
    action: importRowAction("action").notNull(),
    targetStudentId: uuid("target_student_id").references(() => student.id),
    errors: jsonb("errors").$type<ImportJobRowErrorJson[]>().notNull().default([]),
    parsed: jsonb("parsed").$type<Record<string, unknown>>().notNull().default({}),
    diff: jsonb("diff").$type<ImportJobRowDiffJson[]>().notNull().default([]),
    /** Bulk activation email outcome for created rows (Prompt 9.3): sent, failed or rate_limited. */
    activationOutcome: text("activation_outcome"),
    activationAttemptedAt: timestamptz("activation_attempted_at"),
    ...timestamps(),
  },
  (t) => [
    unique("import_job_row_job_row_no_key").on(t.jobId, t.rowNo),
    check(
      "import_job_row_activation_outcome_check",
      sql`${t.activationOutcome} IS NULL OR ${t.activationOutcome} IN ('queued', 'sent', 'failed', 'rate_limited', 'skipped')`,
    ),
    index("import_job_row_job_action_idx").on(t.jobId, t.action),
    index("import_job_row_target_student_idx").on(t.targetStudentId),
    check("import_job_row_row_no_check", sql`${t.rowNo} >= 1`),
    check("import_job_row_errors_array_check", sql`jsonb_typeof(${t.errors}) = 'array'`),
    check("import_job_row_parsed_object_check", sql`jsonb_typeof(${t.parsed}) = 'object'`),
    check("import_job_row_diff_array_check", sql`jsonb_typeof(${t.diff}) = 'array'`),
  ],
);

export const workerHeartbeat = pgTable("worker_heartbeat", {
  id: text("id").primaryKey(),
  startedAt: timestamptz("started_at").notNull(),
  lastSeenAt: timestamptz("last_seen_at").notNull(),
  stoppedAt: timestamptz("stopped_at"),
});
