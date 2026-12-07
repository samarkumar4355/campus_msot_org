import { createServer, type Server } from "node:http";

import { EnvValidationError, loadServerEnv } from "@campus-msot/config/env";
import { codingMetricsWeeklyJob } from "@campus-msot/core/coding-metrics";
import { exportPdfJob, purgeExportsJob } from "@campus-msot/core/exports/worker";
import { databaseReady } from "@campus-msot/core/health";
import {
  importActivationJob,
  notificationEmailJob,
  registerJob,
  startJobWorker,
  type WorkerRuntime,
} from "@campus-msot/core/jobs";
import { createLogger } from "@campus-msot/core/log";
import { maintenancePurgeJob } from "@campus-msot/core/maintenance";
import { manualStatsMaintenanceJob } from "@campus-msot/core/manual-stats";
import { initializeTelemetry, reportError, flushTelemetry } from "@campus-msot/core/observability";
import { opportunityLifecycleJob } from "@campus-msot/core/opportunities";
import {
  fullPreviewJob,
  ranksJob,
  recomputeAllJob,
  recomputeStudentJob,
  snapshotJob,
} from "@campus-msot/core/scoring";
import {
  canaryJob,
  codeforcesJobs,
  runtimeCodeforcesAdapter,
  staleSweepJob,
  githubJobs,
  runtimeGithubAdapter,
} from "@campus-msot/core/sync";
import { closeDb, getDb, schema } from "@campus-msot/db";

const log = createLogger({ name: "worker" });
let runtime: WorkerRuntime | undefined;
let stopping = false;
let healthServer: Server | undefined;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (stopping) return;
  stopping = true;
  log.info({ event: "worker.shutdown", signal }, "worker stopping");
  const guard = setTimeout(() => process.exit(1), 10_000);
  guard.unref();
  try {
    if (healthServer)
      await new Promise<void>((resolve, reject) =>
        healthServer!.close((error) => (error ? reject(error) : resolve())),
      );
    await runtime?.stop();
    await closeDb();
    await flushTelemetry();
  } catch {
    log.error({ event: "worker.shutdown_failed" }, "worker shutdown failed");
    process.exitCode = 1;
  } finally {
    clearTimeout(guard);
  }
}

async function main(): Promise<void> {
  const env = loadServerEnv();
  initializeTelemetry(env, "worker");
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required for the worker.");
  const db = getDb();
  const codeforces = codeforcesJobs(runtimeCodeforcesAdapter(db));
  const github = githubJobs(runtimeGithubAdapter(db));
  await db
    .insert(schema.adapterHealth)
    .values([{ platform: "codeforces" }, { platform: "github" }])
    .onConflictDoNothing();
  runtime = await startJobWorker({
    connectionString: env.DATABASE_URL,
    db,
    logger: log,
    register: async (boss) => {
      await registerJob(boss, importActivationJob, { db, logger: log });
      await registerJob(boss, notificationEmailJob, { db, logger: log });
      await registerJob(boss, staleSweepJob, { db, logger: log });
      await registerJob(boss, manualStatsMaintenanceJob, { db, logger: log });
      await registerJob(boss, codingMetricsWeeklyJob, { db, logger: log });
      await registerJob(boss, codeforces.batch, { db, logger: log });
      await registerJob(boss, codeforces.detail, { db, logger: log });
      await registerJob(boss, canaryJob(codeforces.canary), { db, logger: log });
      await registerJob(boss, github.sync, { db, logger: log });
      await registerJob(boss, github.canary, { db, logger: log });
      await registerJob(boss, github.reclassify, { db, logger: log });
      await registerJob(boss, fullPreviewJob, { db, logger: log });
      await registerJob(boss, recomputeStudentJob, { db, logger: log });
      await registerJob(boss, recomputeAllJob, { db, logger: log });
      await registerJob(boss, ranksJob, { db, logger: log });
      await registerJob(boss, snapshotJob, { db, logger: log });
      await registerJob(boss, opportunityLifecycleJob, { db, logger: log });
      await registerJob(boss, exportPdfJob, { db, logger: log });
      await registerJob(boss, purgeExportsJob, { db, logger: log });
      await registerJob(boss, maintenancePurgeJob, { db, logger: log });
    },
  });
  healthServer = createServer((request, response) => {
    if (request.url !== "/ready") {
      response.writeHead(404);
      response.end();
      return;
    }
    void (async () => {
      const ready = !stopping && Boolean(runtime?.healthy()) && (await databaseReady());
      response.writeHead(ready ? 200 : 503, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      response.end(JSON.stringify({ status: ready ? "ready" : "unavailable" }));
    })().catch(() => {
      response.writeHead(503);
      response.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    healthServer!.once("error", reject);
    healthServer!.listen(env.WORKER_HEALTH_PORT, "0.0.0.0", resolve);
  });
  log.info(
    {
      event: "worker.started",
      workerId: runtime.id,
      queues: [
        "email.send",
        "email.notification",
        "sync.stale_sweep",
        "sync.manual_stats.maintenance",
        "snapshot.coding_metrics.weekly",
        "sync.codeforces.batch",
        "sync.codeforces.detail",
        "canary.codeforces",
        "sync.github.student",
        "canary.github",
        "oss.reclassify",
        "readiness.preview.all",
        "readiness.recompute.student",
        "readiness.recompute.all",
        "readiness.ranks",
        "readiness.snapshot",
        "opportunity.lifecycle",
        "export.pdf",
        "maintenance.exports.purge",
        "maintenance.purge",
      ],
    },
    "worker started",
  );
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
}

main().catch(async (error: unknown) => {
  if (error instanceof EnvValidationError) {
    log.error(
      {
        event: "worker.invalid_env",
        variables: [...error.missing, ...error.invalid.map((entry) => entry.name)],
      },
      "invalid environment",
    );
  } else reportError(error);
  log.error(
    { event: "worker.start_failed" },
    "worker could not start; check environment and database migrations",
  );
  await runtime?.stop();
  await closeDb();
  await flushTelemetry();
  process.exitCode = 1;
});
