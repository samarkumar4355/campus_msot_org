export const JOBS_SCHEMA = "pgboss";
export const JOB_RETRY_POLICY = {
  retryLimit: 4,
  retryDelay: 30,
  retryBackoff: true,
  retryDelayMax: 1800,
} as const;

/**
 * Every pg-boss queue, created by the owner-only `pnpm db:migrate` (the runtime role cannot run
 * DDL). Register a new job by adding its queue here first. Adapter canaries use
 * `canary.<platform>` and are added together with their adapter (Codeforces: Prompt 11.4).
 */
export const JOB_QUEUES = [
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
  "readiness.recompute.all",
  "readiness.recompute.student",
  "readiness.ranks",
  "readiness.preview.all",
  "readiness.snapshot",
  "opportunity.lifecycle",
  "export.pdf",
  "maintenance.exports.purge",
  "maintenance.purge",
] as const;
