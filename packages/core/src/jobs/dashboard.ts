import { sql } from "drizzle-orm";
import { z } from "zod";

import { getDb, JOB_QUEUES, schema, type Executor } from "@campus-msot/db";

import { ForbiddenError, NotFoundError, type Scope } from "../authz";
import { assertValidScope } from "../dal";
import { pgErrorInfo, RuleViolationError } from "../dal/rules";
import { listAdapterHealth, type AdapterHealthView } from "../sync/persist";
import { transactionQueue } from "./client";

export type QueueCounts = {
  name: string;
  created: number;
  retry: number;
  active: number;
  completed: number;
  failed: number;
  cancelled: number;
};

export type JobRunView = {
  id: string;
  name: string;
  state: string;
  attempts: number;
  createdAt: Date;
  completedAt: Date | null;
  reason: string | null;
};

export interface JobsDashboard {
  readonly observedAt: Date;
  readonly queues: readonly QueueCounts[];
  readonly runs: readonly JobRunView[];
  readonly failures: readonly JobRunView[];
  readonly workers: readonly (typeof schema.workerHeartbeat.$inferSelect)[];
  /** Adapter health from the daily canaries (plan.md §12.7); empty until an adapter registers. */
  readonly adapters: readonly AdapterHealthView[];
}

export function assertJobsScope(scope: Scope): void {
  assertValidScope(scope);
  if (scope.audience !== "super_admin")
    throw new ForbiddenError("Only Super Admins can manage jobs.", "role_forbidden");
}

export async function getJobsDashboard(
  scope: Scope,
  db: Executor = getDb(),
  unpaginated = false,
): Promise<JobsDashboard> {
  assertJobsScope(scope);
  const queues = await db.execute<QueueCounts>(sql`
    SELECT q.name,
      count(j.id) FILTER (WHERE j.state = 'created')::int AS created,
      count(j.id) FILTER (WHERE j.state = 'retry')::int AS retry,
      count(j.id) FILTER (WHERE j.state = 'active')::int AS active,
      count(j.id) FILTER (WHERE j.state = 'completed')::int AS completed,
      count(j.id) FILTER (WHERE j.state = 'failed')::int AS failed,
      count(j.id) FILTER (WHERE j.state = 'cancelled')::int AS cancelled
    FROM pgboss.queue q LEFT JOIN pgboss.job j ON j.name = q.name
    GROUP BY q.name ORDER BY q.name ${unpaginated ? sql`` : sql`LIMIT 100`}
  `);
  const runs = await db.execute<JobRunView>(sql`
    SELECT id, name, state, retry_count + CASE WHEN started_on IS NULL THEN 0 ELSE 1 END AS attempts,
      created_on AS "createdAt", completed_on AS "completedAt",
      CASE WHEN state IN ('failed', 'retry') THEN
        CASE output->>'message'
          WHEN 'email_delivery_failed' THEN 'Email delivery failed'
          WHEN 'email_rate_limited' THEN 'Activation email rate limit reached'
          ELSE 'Job failed; see worker logs for its job ID'
        END ELSE NULL END AS reason
    FROM pgboss.job ORDER BY created_on DESC, id DESC ${unpaginated ? sql`` : sql`LIMIT 50`}
  `);
  const workerQuery = db
    .select()
    .from(schema.workerHeartbeat)
    .orderBy(sql`${schema.workerHeartbeat.lastSeenAt} DESC`);
  const workers = await (unpaginated ? workerQuery : workerQuery.limit(20));
  const failures = await db.execute<JobRunView>(sql`
    SELECT id, name, state, retry_count + CASE WHEN started_on IS NULL THEN 0 ELSE 1 END AS attempts,
      created_on AS "createdAt", completed_on AS "completedAt",
      CASE output->>'message'
        WHEN 'email_delivery_failed' THEN 'Email delivery failed'
        WHEN 'email_rate_limited' THEN 'Activation email rate limit reached'
        ELSE 'Job failed; see worker logs for its job ID'
      END AS reason
    FROM pgboss.job WHERE state = 'failed'
    ORDER BY completed_on DESC NULLS LAST, created_on DESC ${unpaginated ? sql`` : sql`LIMIT 20`}
  `);
  return {
    observedAt: new Date(),
    queues: queues.rows,
    runs: runs.rows,
    failures: failures.rows,
    workers,
    adapters: await listAdapterHealth(db),
  };
}

export const RETRYABLE_JOB_QUEUES = JOB_QUEUES;
export const retryJobSchema = z.strictObject({
  queue: z.enum(RETRYABLE_JOB_QUEUES),
  jobId: z.uuid(),
});
export type RetryJobInput = z.output<typeof retryJobSchema>;

export async function retryFailedJob(
  scope: Scope,
  input: RetryJobInput,
  tx: Executor,
): Promise<RetryJobInput> {
  assertJobsScope(scope);
  const data = retryJobSchema.parse(input);
  const [job] = (
    await tx.execute<{ state: string }>(sql`
    SELECT state FROM pgboss.job WHERE name = ${data.queue} AND id = ${data.jobId} FOR UPDATE
  `)
  ).rows;
  if (!job) throw new NotFoundError("Job not found.");
  if (job.state !== "failed") throw new RuleViolationError("Only failed jobs can be re-run.");
  try {
    const result = await tx.transaction((sp) => transactionQueue(sp).retry(data.queue, data.jobId));
    if (result.affected !== 1)
      throw new RuleViolationError("This job could not be re-run. Refresh and try again.");
    return data;
  } catch (error) {
    if (pgErrorInfo(error)?.code === "23505") {
      throw new RuleViolationError(
        "A job with the same key is already queued or running. Refresh to see its progress.",
      );
    }
    throw error;
  }
}
