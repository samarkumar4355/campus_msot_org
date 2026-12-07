import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { PgBoss } from "pg-boss";
import { type z } from "zod";

import {
  JOBS_SCHEMA,
  JOB_RETRY_POLICY,
  schema,
  type Database,
  type Executor,
} from "@campus-msot/db";

import { withLogContext, type Logger } from "../log";
import { reportError } from "../observability/server";

export interface JobContext {
  readonly db: Database;
  readonly logger: Logger;
  readonly jobId: string;
  readonly attempt: number;
  readonly signal?: AbortSignal;
}

const runningJobs = new WeakMap<PgBoss, Set<AbortController>>();

export interface JobDefinition<T extends object> {
  readonly name: string;
  readonly schema: z.ZodType<T>;
  readonly singletonKey: (data: T) => string;
  readonly schedule?: { readonly cron: string; readonly data: T };
  readonly handler: (data: T, context: JobContext) => Promise<Record<string, unknown>>;
  readonly onFinalFailure?: (data: T, context: JobContext) => Promise<void>;
}

export class JobFailureError extends Error {
  override name = "JobFailureError";
  constructor(readonly reason: "email_delivery_failed" | "email_rate_limited" | "job_failed") {
    super(reason);
  }
}

export async function registerJob<T extends object>(
  boss: PgBoss,
  definition: JobDefinition<T>,
  dependencies: Pick<JobContext, "db" | "logger">,
): Promise<void> {
  await boss.createQueue(definition.name, { policy: "exclusive", ...JOB_RETRY_POLICY });
  await boss.updateQueue(definition.name, JOB_RETRY_POLICY);
  if (definition.schedule) {
    const data = definition.schema.parse(definition.schedule.data);
    await boss.schedule(definition.name, definition.schedule.cron, data, {
      tz: "Asia/Kolkata",
      singletonKey: definition.singletonKey(data),
      ...JOB_RETRY_POLICY,
    });
  }
  await boss.work<
    unknown,
    Record<string, unknown>,
    { includeMetadata: true; pollingIntervalSeconds: number }
  >(definition.name, { includeMetadata: true, pollingIntervalSeconds: 0.5 }, async ([job]) => {
    if (!job) throw new JobFailureError("job_failed");
    const controller = new AbortController();
    const controllers = runningJobs.get(boss) ?? new Set<AbortController>();
    runningJobs.set(boss, controllers);
    controllers.add(controller);
    const context: JobContext = {
      ...dependencies,
      jobId: job.id,
      attempt: job.retryCount + 1,
      signal: controller.signal,
    };
    const parsed = definition.schema.safeParse(job.data);
    try {
      if (!parsed.success) throw new JobFailureError("job_failed");
      const result = await withLogContext(job.id, () => definition.handler(parsed.data, context));
      context.logger.info(
        {
          event: "job.completed",
          queue: definition.name,
          jobId: job.id,
          requestId: job.id,
          attempt: context.attempt,
        },
        "job completed",
      );
      return result;
    } catch (error) {
      reportError(error, job.id);
      const reason = error instanceof JobFailureError ? error.reason : "job_failed";
      const final = job.retryCount >= job.retryLimit;
      if (final && parsed.success) {
        try {
          await withLogContext(job.id, () => definition.onFinalFailure?.(parsed.data, context));
        } catch {
          context.logger.error(
            {
              event: "job.final_failure_record_failed",
              queue: definition.name,
              jobId: job.id,
              requestId: job.id,
            },
            "final failure could not be recorded",
          );
          throw new JobFailureError("job_failed");
        }
      }
      context.logger.error(
        {
          event: "job.failed",
          queue: definition.name,
          jobId: job.id,
          requestId: job.id,
          attempt: context.attempt,
          final,
          reason,
        },
        "job failed",
      );
      // pg-boss persists thrown errors; never persist raw SMTP errors, payloads or credentials.
      throw new JobFailureError(reason);
    } finally {
      controllers.delete(controller);
    }
  });
}

export interface WorkerRuntime {
  readonly boss: PgBoss;
  readonly id: string;
  readonly stop: () => Promise<void>;
  readonly healthy: () => boolean;
}

export async function writeWorkerHeartbeat(
  tx: Executor,
  id: string,
  startedAt: Date,
  stoppedAt: Date | null = null,
): Promise<void> {
  await tx
    .insert(schema.workerHeartbeat)
    .values({ id, startedAt, lastSeenAt: new Date(), stoppedAt })
    .onConflictDoUpdate({
      target: schema.workerHeartbeat.id,
      set: { lastSeenAt: new Date(), stoppedAt },
    });
}

export async function startJobWorker(options: {
  readonly connectionString: string;
  readonly db: Database;
  readonly logger: Logger;
  readonly register: (boss: PgBoss) => Promise<void>;
}): Promise<WorkerRuntime> {
  const boss = new PgBoss({
    connectionString: options.connectionString,
    schema: JOBS_SCHEMA,
    migrate: false,
    createSchema: false,
    reindex: false,
    application_name: "campus-msot-worker",
  });
  const id = randomUUID();
  const startedAt = new Date();
  boss.on("error", () =>
    options.logger.error({ event: "worker.queue_error" }, "queue operation failed"),
  );
  try {
    await boss.start();
    await options.register(boss);
    await writeWorkerHeartbeat(options.db, id, startedAt);
  } catch (error) {
    await boss.stop();
    throw error;
  }
  let heartbeatPending: Promise<void> = Promise.resolve();
  let lastHeartbeat = Date.now();
  const timer = setInterval(() => {
    heartbeatPending = heartbeatPending
      .then(async () => {
        await writeWorkerHeartbeat(options.db, id, startedAt);
        lastHeartbeat = Date.now();
        options.logger.info({ event: "worker.heartbeat", workerId: id }, "worker running");
      })
      .catch(() => {
        options.logger.error(
          { event: "worker.heartbeat_failed", workerId: id },
          "worker heartbeat failed",
        );
      });
  }, 15_000);
  let stopping: Promise<void> | undefined;
  return {
    boss,
    id,
    healthy: () => !stopping && Date.now() - lastHeartbeat < 45_000,
    stop: () =>
      (stopping ??= (async () => {
        clearInterval(timer);
        for (const controller of runningJobs.get(boss) ?? []) controller.abort();
        await heartbeatPending;
        await boss.stop({ graceful: true, timeout: 8000 });
        await options.db
          .update(schema.workerHeartbeat)
          .set({ lastSeenAt: new Date(), stoppedAt: new Date() })
          .where(eq(schema.workerHeartbeat.id, id));
        options.logger.info({ event: "worker.stopped", workerId: id }, "worker stopped");
      })()),
  };
}
