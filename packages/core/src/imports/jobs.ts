/**
 * Import job lifecycle after the dry run (Prompt 9.3; plan.md §14.1.1 steps 4–6, §6.5):
 * scoped reads for the preview, Confirm (24 h window → re-validate → apply in one savepoint, all or
 * nothing), and capped, rate-limited activation emails for created students.
 *
 * Every read and write is limited to the caller's `Scope`: a job outside it is "not found" (404),
 * never "forbidden", so job ids cannot be probed across campuses.
 */
import { and, asc, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import { NotFoundError, type Scope } from "../authz";
import { auditedRead } from "../authz/read-audit";
import { assertValidScope } from "../dal";
import { RuleViolationError } from "../dal/rules";
import { enqueue } from "../jobs/client";
import { consume, hashRateLimitKey } from "../ratelimit";
import {
  IMPORT_ACTIVATION_BATCH_LIMIT,
  IMPORT_CELLS_KEY,
  type ImportApplyHooks,
  type ImportContract,
  type ImportFieldDiff,
  type ImportJobStatus,
  type ImportJobSummary,
  type ImportPipelineContext,
  type ImportRowAction,
  type ImportRowError,
  type PlannedImportRow,
  type ValidatedCsvRow,
} from "./types";

const { campus, importJob, importJobRow, student } = schema;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Bulk activation runs allowed per admin per hour (each run sends at most 500 emails). */
export const IMPORT_ACTIVATION_RUNS_PER_HOUR = 5;

export type ImportActivationOutcome = "queued" | "sent" | "failed" | "rate_limited" | "skipped";

export interface ImportJobView {
  readonly id: string;
  readonly kind: string;
  readonly context: Readonly<Record<string, unknown>>;
  readonly campusId: string;
  readonly campusLabel: string;
  readonly createdBy: string;
  readonly fileName: string;
  readonly status: ImportJobStatus;
  readonly summary: ImportJobSummary;
  readonly failureReason: string | null;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly confirmedAt: Date | null;
  readonly appliedAt: Date | null;
  /** Created rows whose student is still `invited` with no account and no successful email yet. */
  readonly pendingActivationCount: number;
  readonly activation: {
    readonly queued: number;
    readonly skipped: number;
    readonly sent: number;
    readonly failed: number;
    readonly rateLimited: number;
  };
}

export interface ImportJobRowView {
  readonly rowNo: number;
  readonly action: ImportRowAction;
  readonly targetStudentId: string | null;
  readonly rollNo: string | null;
  readonly errors: readonly ImportRowError[];
  readonly diff: readonly ImportFieldDiff[];
  readonly activationOutcome: ImportActivationOutcome | null;
}

function assertImportReadScope(scope: Scope): void {
  assertValidScope(scope);
  if (
    scope.audience !== "campus_admin_staff" &&
    scope.audience !== "campus_admin_student" &&
    scope.audience !== "super_admin"
  ) {
    throw new NotFoundError("Import not found.");
  }
}

function academicJobVisibility(scope: Scope) {
  return scope.audience === "super_admin"
    ? undefined
    : or(
        and(
          eq(importJob.kind, "students"),
          sql`NOT (${importJob.summary}->'headers' ?| ARRAY['tenth_pct','twelfth_pct','cgpa','active_backlogs','attendance_pct'])`,
        ),
        and(
          eq(importJob.kind, "assessments"),
          sql`COALESCE((SELECT value = 'true'::jsonb FROM system_setting WHERE key = 'assessments.campusAdminEntry'), true)`,
        ),
      );
}
function jobInScope(scope: Scope, jobId: string) {
  return and(
    eq(importJob.id, jobId),
    campusCondition(importJob.campusId, scope.campusIds),
    academicJobVisibility(scope),
  );
}

function readSummary(raw: unknown): ImportJobSummary {
  const s = (raw ?? {}) as Partial<ImportJobSummary>;
  return {
    totalRows: s.totalRows ?? 0,
    createCount: s.createCount ?? 0,
    updateCount: s.updateCount ?? 0,
    unchangedCount: s.unchangedCount ?? 0,
    rejectCount: s.rejectCount ?? 0,
    headers: s.headers ?? [],
  };
}

function pendingActivationWhere(jobId: string) {
  return and(
    eq(importJobRow.jobId, jobId),
    eq(importJobRow.action, "create"),
    or(
      isNull(importJobRow.activationOutcome),
      inArray(importJobRow.activationOutcome, ["failed", "rate_limited"]),
    ),
    eq(student.status, "invited"),
    isNull(student.userId),
  );
}

/** One import job within `scope`, with its preview summary and activation progress. */
export async function getImportJob(
  scope: Scope,
  jobId: string,
  db: Executor = getDb(),
): Promise<ImportJobView> {
  return auditedRead(scope, jobId, db, async () => {
    assertImportReadScope(scope);
    if (!UUID_RE.test(jobId)) throw new NotFoundError("Import not found.");
    const [row] = await db
      .select({
        job: importJob,
        campusName: campus.name,
        campusDisplayLabel: campus.displayLabel,
      })
      .from(importJob)
      .innerJoin(campus, eq(campus.id, importJob.campusId))
      .where(jobInScope(scope, jobId))
      .limit(1);
    if (!row) throw new NotFoundError("Import not found.");

    const [pending] = await db
      .select({ n: count() })
      .from(importJobRow)
      .innerJoin(student, eq(student.id, importJobRow.targetStudentId))
      .where(pendingActivationWhere(jobId));
    const outcomes = await db
      .select({ outcome: importJobRow.activationOutcome, n: count() })
      .from(importJobRow)
      .where(and(eq(importJobRow.jobId, jobId), sql`${importJobRow.activationOutcome} IS NOT NULL`))
      .groupBy(importJobRow.activationOutcome);
    const tally = (o: ImportActivationOutcome) => outcomes.find((r) => r.outcome === o)?.n ?? 0;

    const job = row.job;
    return {
      id: job.id,
      kind: job.kind,
      context: job.context,
      campusId: job.campusId,
      campusLabel: row.campusDisplayLabel ?? row.campusName,
      createdBy: job.createdBy,
      fileName: job.fileName,
      status: job.status,
      summary: readSummary(job.summary),
      failureReason: job.failureReason,
      createdAt: job.createdAt,
      expiresAt: job.expiresAt,
      confirmedAt: job.confirmedAt,
      appliedAt: job.appliedAt,
      pendingActivationCount: job.status === "applied" ? (pending?.n ?? 0) : 0,
      activation: {
        queued: tally("queued"),
        skipped: tally("skipped"),
        sent: tally("sent"),
        failed: tally("failed"),
        rateLimited: tally("rate_limited"),
      },
    };
  });
}

function toRowView(r: typeof importJobRow.$inferSelect): ImportJobRowView {
  const parsed = r.parsed as { rollNo?: unknown };
  return {
    rowNo: r.rowNo,
    action: r.action,
    targetStudentId: r.targetStudentId,
    rollNo: typeof parsed.rollNo === "string" ? parsed.rollNo : null,
    errors: r.errors,
    diff: r.diff,
    activationOutcome: (r.activationOutcome as ImportActivationOutcome | null) ?? null,
  };
}

/** Preview rows of a job within `scope`, optionally filtered by action, paginated (≤ 200). */
export async function listImportJobRows(
  scope: Scope,
  jobId: string,
  options: {
    readonly action?: ImportRowAction;
    readonly page?: number;
    readonly pageSize?: number;
  } = {},
  db: Executor = getDb(),
): Promise<{ rows: readonly ImportJobRowView[]; total: number; page: number; pageSize: number }> {
  await getImportJob(scope, jobId, db);
  const pageSize = Math.min(Math.max(1, Math.trunc(options.pageSize ?? 50)), 200);
  const where = and(
    eq(importJobRow.jobId, jobId),
    options.action ? eq(importJobRow.action, options.action) : undefined,
  );
  const [totalRow] = await db.select({ n: count() }).from(importJobRow).where(where);
  const total = totalRow?.n ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Math.trunc(options.page ?? 1)), lastPage);
  const rows = await db
    .select()
    .from(importJobRow)
    .where(where)
    .orderBy(asc(importJobRow.rowNo))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { rows: rows.map(toRowView), total, page, pageSize };
}

/** Every row of a job within `scope`, for the report CSV. */
export async function listAllImportJobRows(
  scope: Scope,
  jobId: string,
  db: Executor = getDb(),
): Promise<{ job: ImportJobView; rows: readonly ImportJobRowView[] }> {
  const job = await getImportJob(scope, jobId, db);
  const rows = await db
    .select()
    .from(importJobRow)
    .where(eq(importJobRow.jobId, jobId))
    .orderBy(asc(importJobRow.rowNo));
  return { job, rows: rows.map(toRowView) };
}

export interface ImportJobListItem {
  readonly id: string;
  readonly campusLabel: string;
  readonly fileName: string;
  readonly status: ImportJobStatus;
  readonly summary: ImportJobSummary;
  readonly createdAt: Date;
}

/** Recent import jobs within `scope` (newest first), optionally for one campus. */
export async function listRecentImportJobs(
  scope: Scope,
  options: {
    readonly campusId?: string | null;
    readonly limit?: number;
    readonly unpaginated?: boolean;
  } = {},
  db: Executor = getDb(),
): Promise<readonly ImportJobListItem[]> {
  assertImportReadScope(scope);
  const query = db
    .select({
      id: importJob.id,
      fileName: importJob.fileName,
      status: importJob.status,
      summary: importJob.summary,
      createdAt: importJob.createdAt,
      campusName: campus.name,
      campusDisplayLabel: campus.displayLabel,
    })
    .from(importJob)
    .innerJoin(campus, eq(campus.id, importJob.campusId))
    .where(
      and(
        campusCondition(importJob.campusId, scope.campusIds),
        options.campusId ? eq(importJob.campusId, options.campusId) : undefined,
        academicJobVisibility(scope),
      ),
    )
    .orderBy(desc(importJob.createdAt));
  const rows = await (options.unpaginated
    ? query
    : query.limit(Math.min(Math.max(1, options.limit ?? 10), 50)));
  return rows.map((r) => ({
    id: r.id,
    campusLabel: r.campusDisplayLabel ?? r.campusName,
    fileName: r.fileName,
    status: r.status,
    summary: readSummary(r.summary),
    createdAt: r.createdAt,
  }));
}

// ── Confirm ─────────────────────────────────────────────────────────────────────────────────────

export interface ConfirmImportInput {
  readonly jobId: string;
  readonly actorUserId: string;
  readonly now?: Date;
  readonly hooks?: ImportApplyHooks;
}

export interface ConfirmImportResult {
  readonly jobId: string;
  readonly campusId: string;
  readonly outcome: "applied" | "failed" | "expired";
  readonly failureReason: string | null;
  readonly summary: ImportJobSummary;
  readonly appliedRows: number;
  readonly createdCount: number;
}

const MAX_STALE_ROWS_LISTED = 10;

/** JSON with object keys sorted: `jsonb` does not keep key order, so plain stringify would differ. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

function samePlan(stored: typeof importJobRow.$inferSelect, fresh: PlannedImportRow | undefined) {
  if (!fresh) return false;
  return (
    stored.action === fresh.action &&
    (stored.targetStudentId ?? null) === (fresh.targetStudentId ?? null) &&
    canonicalJson(stored.diff) === canonicalJson(fresh.diff)
  );
}

function friendlyApplyFailure(error: unknown, rowNo: number | null): string {
  const where = rowNo === null ? "" : ` (while applying row ${rowNo})`;
  if (error instanceof RuleViolationError) return `${error.message}${where} Nothing was changed.`;
  return `The import could not be applied${where}, so nothing was changed. Upload the file again; if it keeps failing, contact Mirai HQ.`;
}

/**
 * Confirm a validated job (plan.md §14.1.1 step 5). Inside the caller's transaction:
 * 1. Lock the job (scoped; outside the scope → 404) and require status `validated`.
 * 2. Past the 24 h window → status `expired`, nothing applied.
 * 3. In ONE savepoint: re-validate every stored row against the current database (the fresh plan
 *    must equal the previewed plan, or the job fails with the rows that changed), then apply all
 *    `create` / `update` rows. Any error rolls the savepoint back (all or nothing) and the job is
 *    marked `failed` with the reason.
 * 4. On success → status `applied`, `target_student_id` recorded for created rows.
 */
export async function confirmImportJob<
  TParsed,
  TRefs,
  TExisting,
  TPayload extends Record<string, unknown>,
>(
  scope: Scope,
  contract: ImportContract<TParsed, TRefs, TExisting, TPayload>,
  input: ConfirmImportInput,
  db: Executor,
): Promise<ConfirmImportResult> {
  assertImportReadScope(scope);
  if (!contract.apply) throw new Error(`Import contract "${contract.kind}" cannot be applied.`);
  const apply = contract.apply;
  const now = input.now ?? new Date();
  if (!UUID_RE.test(input.jobId)) throw new NotFoundError("Import not found.");

  const [job] = await db
    .select()
    .from(importJob)
    .where(jobInScope(scope, input.jobId))
    .for("update")
    .limit(1);
  if (!job || job.kind !== contract.kind) throw new NotFoundError("Import not found.");
  if (job.status !== "validated") {
    throw new RuleViolationError(
      `This import is already ${job.status}. Upload the file again to start a new import.`,
      undefined,
      "import_not_validated",
    );
  }

  const summary = readSummary(job.summary);
  contract.assertColumnsAllowed?.(scope, summary.headers);
  if (canonicalJson(job.context) !== canonicalJson(contract.context ?? {}))
    throw new NotFoundError("Import context mismatch.");
  if (
    (contract.rejectInvalidRows ||
      summary.headers.some((h) =>
        ["tenth_pct", "twelfth_pct", "cgpa", "active_backlogs", "attendance_pct"].includes(h),
      )) &&
    summary.rejectCount > 0
  )
    throw new RuleViolationError("Fix every rejected row and upload again before confirming.");
  const base = { jobId: job.id, campusId: job.campusId, summary };

  if (now.getTime() > job.expiresAt.getTime()) {
    const reason =
      "The 24-hour confirmation window has passed. Upload the file again for a fresh preview.";
    await db
      .update(importJob)
      .set({ status: "expired", failureReason: reason })
      .where(eq(importJob.id, job.id));
    return { ...base, outcome: "expired", failureReason: reason, appliedRows: 0, createdCount: 0 };
  }

  const storedRows = await db
    .select()
    .from(importJobRow)
    .where(eq(importJobRow.jobId, job.id))
    .orderBy(asc(importJobRow.rowNo));

  const progress: { rowNo: number | null } = { rowNo: null };
  try {
    const { appliedRows, createdCount } = await db.transaction(async (sp) => {
      const ctx: ImportPipelineContext = {
        scope,
        db: sp,
        campusId: job.campusId,
        actorUserId: input.actorUserId,
        now,
      };

      // Re-validate the stored parsed cells against the current database state.
      const validated: ValidatedCsvRow<TParsed>[] = storedRows.map((r) => {
        const cells = (r.parsed[IMPORT_CELLS_KEY] ?? {}) as Record<string, string>;
        const result = contract.rowSchema.safeParse(cells);
        return result.success
          ? { rowNo: r.rowNo, raw: cells, parsed: result.data, errors: [] }
          : {
              rowNo: r.rowNo,
              raw: cells,
              parsed: null,
              errors: result.error.issues.map((i) => ({
                code: "row_schema_invalid",
                message: i.message,
              })),
            };
      });
      const refs = await contract.resolveRefs(ctx);
      const existing = await contract.matchExisting(ctx, validated, refs);
      const fresh = await contract.diff(ctx, validated, refs, existing);
      const freshByRow = new Map(fresh.map((r) => [r.rowNo, r]));
      const stale = storedRows
        .filter((r) => !samePlan(r, freshByRow.get(r.rowNo)))
        .map((r) => r.rowNo);
      if (stale.length > 0) {
        const listed = stale.slice(0, MAX_STALE_ROWS_LISTED).join(", ");
        const more =
          stale.length > MAX_STALE_ROWS_LISTED
            ? ` and ${stale.length - MAX_STALE_ROWS_LISTED} more`
            : "";
        throw new RuleViolationError(
          `The roster changed since this preview (row${stale.length === 1 ? "" : "s"} ${listed}${more}). Upload the file again for a fresh preview.`,
          undefined,
          "import_stale",
        );
      }

      const toApply = fresh.filter((r) => r.action === "create" || r.action === "update");
      const result = await apply(ctx, toApply, {
        beforeRow: async (rowNo) => {
          progress.rowNo = rowNo;
          await input.hooks?.beforeRow?.(rowNo);
        },
        afterRow: async (rowNo) => {
          await input.hooks?.afterRow?.(rowNo);
        },
      });
      for (const [rowNo, id] of result.createdByRowNo) {
        await sp
          .update(importJobRow)
          .set({ targetStudentId: id })
          .where(and(eq(importJobRow.jobId, job.id), eq(importJobRow.rowNo, rowNo)));
      }
      return { appliedRows: result.appliedRows, createdCount: result.createdByRowNo.size };
    });

    await db
      .update(importJob)
      .set({ status: "applied", confirmedAt: now, appliedAt: now, failureReason: null })
      .where(eq(importJob.id, job.id));
    return { ...base, outcome: "applied", failureReason: null, appliedRows, createdCount };
  } catch (error) {
    // The savepoint is rolled back: no student, enrolment or profile change survives.
    const reason = friendlyApplyFailure(error, progress.rowNo);
    await db
      .update(importJob)
      .set({ status: "failed", confirmedAt: now, failureReason: reason })
      .where(eq(importJob.id, job.id));
    return { ...base, outcome: "failed", failureReason: reason, appliedRows: 0, createdCount: 0 };
  }
}

// ── Activation emails ───────────────────────────────────────────────────────────────────────────

export interface SendImportActivationsInput {
  readonly jobId: string;
  readonly actorUserId: string;
  readonly now?: Date;
  readonly secret?: string;
  readonly limit?: number;
}

export interface SendImportActivationsResult {
  readonly jobId: string;
  readonly campusId: string;
  readonly queued: number;
  readonly remaining: number;
}

/** Enqueue at most 500 emails atomically with their import-row status and the action's audit. */
export async function sendImportActivationEmails(
  scope: Scope,
  input: SendImportActivationsInput,
  db: Executor,
): Promise<SendImportActivationsResult> {
  const job = await getImportJob(scope, input.jobId, db);
  await db
    .select({ id: importJob.id })
    .from(importJob)
    .where(eq(importJob.id, job.id))
    .for("update");
  if (job.status !== "applied") {
    throw new RuleViolationError(
      "Activation emails can be sent only after the import has been applied.",
      undefined,
      "import_not_applied",
    );
  }
  const limit = Math.min(
    Math.max(1, Math.trunc(input.limit ?? IMPORT_ACTIVATION_BATCH_LIMIT)),
    IMPORT_ACTIVATION_BATCH_LIMIT,
  );
  const candidates = await db
    .select({ rowId: importJobRow.id })
    .from(importJobRow)
    .innerJoin(student, eq(student.id, importJobRow.targetStudentId))
    .where(and(pendingActivationWhere(job.id), eq(student.campusId, job.campusId)))
    .orderBy(asc(importJobRow.rowNo))
    .limit(limit);
  if (candidates.length === 0) {
    throw new RuleViolationError(
      "There are no new students waiting for an activation email from this import.",
      undefined,
      "import_no_pending_activation",
    );
  }
  const now = input.now ?? new Date();
  const secret = input.secret ?? loadServerEnv().BETTER_AUTH_SECRET;
  const run = await consume(
    hashRateLimitKey("import-activation-run", input.actorUserId, secret),
    IMPORT_ACTIVATION_RUNS_PER_HOUR,
    3600,
    { db, now },
  );
  if (!run.allowed) {
    throw new RuleViolationError(
      `You have sent ${IMPORT_ACTIVATION_RUNS_PER_HOUR} batches of activation emails in the last hour. Try again later.`,
      undefined,
      "import_activation_rate_limited",
    );
  }
  let queued = 0;
  for (const candidate of candidates) {
    const id = await enqueue(db, "email.send", {
      importJobId: job.id,
      rowId: candidate.rowId,
      campusId: job.campusId,
    });
    if (id) {
      queued++;
      await db
        .update(importJobRow)
        .set({ activationOutcome: "queued", activationAttemptedAt: null })
        .where(eq(importJobRow.id, candidate.rowId));
    }
  }
  const [remaining] = await db
    .select({ n: count() })
    .from(importJobRow)
    .innerJoin(student, eq(student.id, importJobRow.targetStudentId))
    .where(pendingActivationWhere(job.id));
  return { jobId: job.id, campusId: job.campusId, queued, remaining: remaining?.n ?? 0 };
}
