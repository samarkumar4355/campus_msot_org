import { and, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";

import { campusCondition, getDb, JOB_RETRY_POLICY, schema, type Executor } from "@campus-msot/db";
import {
  deriveDataState,
  type AdapterErrorCode,
  type CodingMetrics,
  type DataState,
  type CanaryDefinition,
} from "@campus-msot/integrations";
import {
  type CodeforcesAdapter,
  metricsResult,
  userInfoSchema,
  userMetrics,
} from "@campus-msot/integrations/codeforces";

import { ForbiddenError, NotFoundError, type Scope } from "../authz";
import { assertValidScope } from "../dal";
import { RuleViolationError } from "../dal/rules";
import { transactionQueue, type JobDefinition } from "../jobs";
import { hashRateLimitKey } from "../ratelimit";
import { enqueueStudentRecompute } from "../scoring/recompute";
import { getSetting } from "../settings";
import { runtimeCodeforcesAdapter } from "./codeforces-client";
import { ensureSyncState, recordAdapterResult } from "./persist";

const accountWhere = (id: string) =>
  and(
    eq(schema.externalAccount.id, id),
    eq(schema.externalAccount.platform, "codeforces"),
    eq(schema.externalAccount.active, true),
  );
export const codeforcesDetailSchema = z.strictObject({
  externalAccountId: z.uuid(),
  user: userInfoSchema.optional(),
});

export async function enqueueCodeforcesSync(
  tx: Executor,
  externalAccountId: string,
): Promise<string | null> {
  await ensureSyncState(tx, externalAccountId);
  return transactionQueue(tx).send(
    "sync.codeforces.detail",
    { externalAccountId },
    { ...JOB_RETRY_POLICY, singletonKey: externalAccountId },
  );
}
export async function enqueueFirstCodeforcesSync(tx: Executor, studentId: string): Promise<void> {
  const accounts = await tx
    .select({ id: schema.externalAccount.id })
    .from(schema.externalAccount)
    .where(
      and(
        eq(schema.externalAccount.studentId, studentId),
        eq(schema.externalAccount.platform, "codeforces"),
        eq(schema.externalAccount.active, true),
      ),
    );
  for (const account of accounts) await enqueueCodeforcesSync(tx, account.id);
}
export async function archiveCodeforcesMetrics(tx: Executor, studentId: string): Promise<void> {
  const [current] = await tx
    .select()
    .from(schema.codingMetricsCurrent)
    .where(
      and(
        eq(schema.codingMetricsCurrent.studentId, studentId),
        eq(schema.codingMetricsCurrent.platform, "codeforces"),
      ),
    );
  if (current)
    await tx.insert(schema.codingMetricsHistory).values({ ...current, capturedAt: new Date() });
  await tx
    .delete(schema.codingMetricsCurrent)
    .where(
      and(
        eq(schema.codingMetricsCurrent.studentId, studentId),
        eq(schema.codingMetricsCurrent.platform, "codeforces"),
      ),
    );
  await enqueueStudentRecompute(studentId, tx);
}

export function codeforcesJobs(adapter: CodeforcesAdapter) {
  const batchSchema = z.strictObject({ kind: z.literal("batch") });
  const detail: JobDefinition<z.output<typeof codeforcesDetailSchema>> = {
    name: "sync.codeforces.detail",
    schema: codeforcesDetailSchema,
    singletonKey: (data) => data.externalAccountId,
    handler: async (data, context) => {
      const [account] = await context.db
        .select()
        .from(schema.externalAccount)
        .where(accountWhere(data.externalAccountId));
      if (!account) return { skipped: true };
      const signal = AbortSignal.any([
        AbortSignal.timeout(30 * 60_000),
        ...(context.signal ? [context.signal] : []),
      ]);
      const user =
        (context.attempt === 1 ? data.user : undefined) ??
        (await adapter.users([account.handle], signal)).get(account.handle.toLowerCase());
      if (!user || "ok" in user) {
        await recordAdapterResult(context.db, {
          externalAccountId: account.id,
          result: user ?? { ok: false, error: "schema_changed" },
          adapterVersion: adapter.version,
        });
        if (!user || user.error !== "not_found") throw new Error("codeforces_sync_failed");
        return { ok: false };
      }
      const [cursor] = await context.db
        .select()
        .from(schema.codeforcesCursor)
        .where(eq(schema.codeforcesCursor.externalAccountId, account.id));
      const outcome = await adapter.detail(
        account.handle,
        user,
        cursor ?? { lastSubmissionId: null, acceptedProblems: [] },
        signal,
      );
      await context.db.transaction(async (tx) => {
        const recorded = await recordAdapterResult(tx, {
          externalAccountId: account.id,
          result: outcome.result,
          adapterVersion: adapter.version,
        });
        if (recorded.recorded && "cursor" in outcome)
          await tx
            .insert(schema.codeforcesCursor)
            .values({
              externalAccountId: account.id,
              lastSubmissionId: outcome.cursor.lastSubmissionId,
              acceptedProblems: [...outcome.cursor.acceptedProblems],
            })
            .onConflictDoUpdate({
              target: schema.codeforcesCursor.externalAccountId,
              set: {
                lastSubmissionId: outcome.cursor.lastSubmissionId,
                acceptedProblems: [...outcome.cursor.acceptedProblems],
              },
            });
      });
      // HTTP retries are exhausted before this safe failure; pg-boss supplies the outer backoff.
      if (!outcome.result.ok && outcome.result.error !== "not_found")
        throw new Error("codeforces_sync_failed");
      return { ok: outcome.result.ok };
    },
  };
  const batch: JobDefinition<z.output<typeof batchSchema>> = {
    name: "sync.codeforces.batch",
    schema: batchSchema,
    singletonKey: () => "codeforces-batch",
    schedule: { cron: "0 */12 * * *", data: { kind: "batch" } },
    handler: async (_data, context) => {
      const accounts = await context.db
        .select()
        .from(schema.externalAccount)
        .where(
          and(
            eq(schema.externalAccount.platform, "codeforces"),
            eq(schema.externalAccount.active, true),
          ),
        );
      const users = await adapter.users(
        accounts.map((a) => a.handle),
        AbortSignal.any([
          AbortSignal.timeout(30 * 60_000),
          ...(context.signal ? [context.signal] : []),
        ]),
      );
      let retryableFailure = false;
      for (const account of accounts) {
        const user = users.get(account.handle.toLowerCase());
        if (!user || "ok" in user) {
          await recordAdapterResult(context.db, {
            externalAccountId: account.id,
            result: user ?? { ok: false, error: "schema_changed" },
            adapterVersion: adapter.version,
          });
          if (!user || user.error !== "not_found") retryableFailure = true;
          continue;
        }
        await context.db.transaction(async (tx) => {
          const [active] = await tx
            .select({ id: schema.externalAccount.id })
            .from(schema.externalAccount)
            .where(accountWhere(account.id))
            .for("update");
          if (!active) return;
          const [current] = await tx
            .select()
            .from(schema.codingMetricsCurrent)
            .where(
              and(
                eq(schema.codingMetricsCurrent.studentId, account.studentId),
                eq(schema.codingMetricsCurrent.platform, "codeforces"),
              ),
            );
          const retained: Partial<CodingMetrics> = {
            ...(current?.solvedTotal !== null && current?.solvedTotal !== undefined
              ? { solvedTotal: current.solvedTotal }
              : {}),
            ...(current?.contestsCount !== null && current?.contestsCount !== undefined
              ? { contestsCount: current.contestsCount }
              : {}),
            ...(current?.lastContestDelta !== null && current?.lastContestDelta !== undefined
              ? { lastContestDelta: current.lastContestDelta }
              : {}),
          };
          const recorded = await recordAdapterResult(tx, {
            externalAccountId: account.id,
            result: metricsResult({ ...retained, ...userMetrics(user) }),
            adapterVersion: adapter.version,
          });
          if (recorded.recorded)
            await transactionQueue(tx).send(
              "sync.codeforces.detail",
              { externalAccountId: account.id, user },
              { ...JOB_RETRY_POLICY, singletonKey: account.id },
            );
        });
      }
      if (retryableFailure) throw new Error("codeforces_batch_failed");
      return { accounts: accounts.length };
    },
  };
  const canary: CanaryDefinition<CodingMetrics> = {
    adapter,
    handle: "MikeMirzayanov",
    expect: (data) =>
      typeof data.solvedTotal === "number" && typeof data.contestsCount === "number",
  };
  return { batch, detail, canary };
}

/** Supervisor-detected expiry/crashes do not invoke a handler's final-failure callback. */
export async function reconcileCodeforcesFailures(db: Executor): Promise<number> {
  const failed = await db.execute<{ externalAccountId: string; completedAt: string }>(sql`
    select distinct on (a.id) a.id as "externalAccountId", j.completed_on as "completedAt"
    from pgboss.job j
    join external_account a on a.id::text = j.data->>'externalAccountId'
    left join platform_sync_state s on s.external_account_id = a.id
    where j.name = 'sync.codeforces.detail' and j.state = 'failed'
      and a.platform = 'codeforces' and a.active
      and date_trunc('milliseconds', j.completed_on) > coalesce(s.last_attempt_at, 'epoch'::timestamptz)
      and (j.started_on is null or s.last_attempt_at is null or s.last_attempt_at < date_trunc('milliseconds', j.started_on))
    order by a.id, j.completed_on desc
  `);
  let recorded = 0;
  for (const row of failed.rows) {
    const outcome = await recordAdapterResult(db, {
      externalAccountId: row.externalAccountId,
      result: { ok: false, error: "upstream_error" },
      adapterVersion: "codeforces-1",
      now: new Date(row.completedAt),
    });
    if (outcome.recorded) recorded++;
  }
  return recorded;
}

async function scopedStudent(scope: Scope, db: Executor, studentId: string) {
  assertValidScope(scope);
  if (scope.audience === "self") {
    if (scope.ownStudentId !== studentId) throw new NotFoundError("Student not found.");
  } else if (
    !["campus_admin_staff", "campus_admin_student", "super_admin"].includes(scope.audience)
  )
    throw new ForbiddenError();
  const [student] = await db
    .select({ id: schema.student.id, campusId: schema.student.campusId })
    .from(schema.student)
    .where(
      and(
        eq(schema.student.id, studentId),
        campusCondition(schema.student.campusId, scope.campusIds),
      ),
    )
    .limit(1);
  if (!student) throw new NotFoundError("Student not found.");
  return student;
}
export async function requestCodeforcesResync(
  scope: Scope,
  tx: Executor,
  input: { readonly studentId: string; readonly actorUserId: string },
) {
  const student = await scopedStudent(scope, tx, input.studentId);
  const [account] = await tx
    .select({ id: schema.externalAccount.id })
    .from(schema.externalAccount)
    .where(
      and(
        eq(schema.externalAccount.studentId, student.id),
        eq(schema.externalAccount.platform, "codeforces"),
        eq(schema.externalAccount.active, true),
      ),
    );
  if (!account) throw new NotFoundError("Link Codeforces first.");
  const limit = scope.audience === "self" ? 3 : 10;
  // Actor-wide rolling hour, serialized across targets and app instances; denied calls never enqueue.
  const key = hashRateLimitKey(
    "codeforces-resync",
    `${scope.audience === "self" ? "self" : "admin"}:${input.actorUserId}`,
  );
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
  const now = new Date();
  const [bucket] = await tx
    .select({ count: sql<number>`coalesce(sum(${schema.rateLimitBucket.count}), 0)::integer` })
    .from(schema.rateLimitBucket)
    .where(
      and(
        eq(schema.rateLimitBucket.key, key),
        gt(schema.rateLimitBucket.windowStart, new Date(now.getTime() - 3_600_000)),
      ),
    );
  if ((bucket?.count ?? 0) >= limit)
    throw new RuleViolationError(
      `Resync limit reached (${limit} per hour). Try again later.`,
      undefined,
      "resync_rate_limited",
    );
  await tx
    .insert(schema.rateLimitBucket)
    .values({ key, windowStart: now, count: 1, expiresAt: new Date(now.getTime() + 3_600_000) })
    .onConflictDoUpdate({
      target: [schema.rateLimitBucket.key, schema.rateLimitBucket.windowStart],
      set: { count: sql`${schema.rateLimitBucket.count} + 1` },
    });
  const jobId = await enqueueCodeforcesSync(tx, account.id);
  return { studentId: student.id, campusId: student.campusId, jobId, queued: jobId !== null };
}
export interface CodeforcesCardData {
  readonly studentId: string;
  readonly handle: string | null;
  readonly url: string | null;
  readonly state: DataState;
  readonly lastSuccessAt: Date | null;
  readonly failureReason: string | null;
  readonly metrics: {
    readonly rating: number | null;
    readonly maxRating: number | null;
    readonly rankTitle: string | null;
    readonly maxRankTitle: string | null;
    readonly solvedTotal: number | null;
    readonly contestsCount: number | null;
    readonly lastContestDelta: number | null;
  } | null;
}
export async function getCodeforcesCard(
  scope: Scope,
  studentId: string,
  db: Executor = getDb(),
): Promise<CodeforcesCardData> {
  await scopedStudent(scope, db, studentId);
  const [row] = await db
    .select({
      account: schema.externalAccount,
      state: schema.platformSyncState,
      metrics: schema.codingMetricsCurrent,
    })
    .from(schema.externalAccount)
    .leftJoin(
      schema.platformSyncState,
      eq(schema.platformSyncState.externalAccountId, schema.externalAccount.id),
    )
    .leftJoin(
      schema.codingMetricsCurrent,
      and(
        eq(schema.codingMetricsCurrent.studentId, studentId),
        eq(schema.codingMetricsCurrent.platform, "codeforces"),
      ),
    )
    .where(
      and(
        eq(schema.externalAccount.studentId, studentId),
        eq(schema.externalAccount.platform, "codeforces"),
        eq(schema.externalAccount.active, true),
      ),
    )
    .limit(1);
  const derived = deriveDataState({
    linked: !!row,
    sync: row?.state
      ? { ...row.state, failureReason: row.state.failureReason as AdapterErrorCode | null }
      : null,
    thresholds: await getSetting(db, "sync.stalenessThresholds"),
    now: new Date(),
  });
  return {
    studentId,
    handle: row?.account.handle ?? null,
    url: row?.account.profileUrl ?? null,
    state: derived.state,
    lastSuccessAt: derived.at,
    failureReason: derived.reason,
    metrics: row?.metrics ?? null,
  };
}
export { runtimeCodeforcesAdapter };
