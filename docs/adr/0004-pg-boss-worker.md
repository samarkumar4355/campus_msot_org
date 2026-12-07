# ADR-0004: Background jobs with pg-boss in a separate worker

- **Status:** Accepted (worker skeleton in Phase 1; pg-boss in Phase 11)
- **Date:** 2026-11-27
- **Refs:** plan.md §7.1, §7.2, §8.2, §8.3, §18.2

## Context

Platform syncs, readiness recomputes, imports, snapshots, PDF exports and lifecycle jobs run on a
schedule or take longer than a web request. Serverless timeouts alone are not enough, and web
requests must never call third-party platforms synchronously.

## Decision

- A long-running **`apps/worker`** process, deployed separately from the web app. It serves no HTTP
  (a health port at most).
- **pg-boss** as the queue: Postgres-backed, with cron schedules, retries with backoff and singleton
  keys, so no extra infrastructure is needed.
- Handlers are idempotent; long operations are state machines (import, export, snapshot).
- Phase 1 ships only an idle worker: structured "worker idle" heartbeat, fail-fast env validation,
  and graceful shutdown on SIGTERM/SIGINT (with a 10 s forced-exit guard). Dev runs with `tsx watch`;
  production runs an esbuild bundle (`node dist/index.js`).

## Alternatives considered

- **BullMQ + Redis:** a second stateful system to run and back up.
- **Inngest / Trigger.dev (hosted):** external dependency and data leaving our infrastructure.
- **Platform cron only (e.g. Vercel Cron):** no retries, queueing or long-running work.

## Consequences

- A second replica is safe, because pg-boss locks jobs.
- Job load shares the primary database; keep jobs batched and indexed, and monitor queue depth
  (`/hq/jobs`, plan.md §18.4).
- Shutdown must stop pg-boss gracefully before exit (Phase 11 extends the existing shutdown hook).
