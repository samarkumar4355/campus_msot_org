/**
 * Sync jobs (Prompt 11.3). Registered by the worker with `registerJob`; schedules run in
 * Asia/Kolkata. Every queue must also be listed in `JOB_QUEUES` (`@campus-msot/db`).
 */
import { z } from "zod";

import {
  CANARY_DEFAULT_CRON,
  canaryQueueName,
  runCanary,
  type CanaryDefinition,
} from "@campus-msot/integrations";

import { reconcileCodeforcesFailures } from "./codeforces";
import { recordCanaryOutcome, sweepStaleSyncStates } from "./persist";

import type { JobDefinition } from "../jobs";

const sweepSchema = z.strictObject({ kind: z.literal("stale_sweep") });

/** Hourly: `ok` → `stale` past the API staleness threshold from settings. */
export const staleSweepJob: JobDefinition<z.output<typeof sweepSchema>> = {
  name: "sync.stale_sweep",
  schema: sweepSchema,
  singletonKey: () => "sync.stale_sweep",
  schedule: { cron: "5 * * * *", data: { kind: "stale_sweep" } },
  handler: async (_data, context) => ({
    reconciledFailures: await reconcileCodeforcesFailures(context.db),
    markedStale: await sweepStaleSyncStates(context.db),
  }),
};

const canarySchema = z.strictObject({ kind: z.literal("canary") });

/**
 * The daily canary for one adapter (plan.md §12.7). A failed canary is a successful job run: it
 * records `degraded` on `adapter_health` (shown on `/hq/jobs`) instead of retrying.
 */
export function canaryJob<TMetrics>(
  definition: CanaryDefinition<TMetrics>,
): JobDefinition<z.output<typeof canarySchema>> {
  const platform = definition.adapter.platform;
  return {
    name: canaryQueueName(platform),
    schema: canarySchema,
    singletonKey: () => canaryQueueName(platform),
    schedule: { cron: definition.cron ?? CANARY_DEFAULT_CRON, data: { kind: "canary" } },
    handler: async (_data, context) => {
      const outcome = await runCanary(definition, { signal: context.signal });
      await recordCanaryOutcome(context.db, platform, outcome);
      return outcome.ok ? { ok: true } : { ok: false, reason: outcome.reason };
    },
  };
}
