import { and, eq, inArray, lte } from "drizzle-orm";
import { z } from "zod";

import { schema, withTransaction, type Executor } from "@campus-msot/db";

import { createNotification } from "../notifications";
import { enqueueStudentRecompute } from "../scoring/recompute";
import { getSetting } from "../settings";

import type { JobDefinition } from "../jobs";

const DAY_MS = 86_400_000;
const reminderSchema = z.strictObject({ kind: z.literal("manual_stats_maintenance") });

function platformLabel(platform: "leetcode" | "codechef" | "gfg"): string {
  if (platform === "leetcode") return "LeetCode";
  if (platform === "codechef") return "CodeChef";
  return "GFG";
}

export interface ManualStatsMaintenanceResult {
  readonly markedStale: number;
  readonly remindersCreated: number;
}

/** Marks expired manual verification and emits at most one reminder per 30-day age bucket. */
export async function runManualStatsMaintenance(
  db: Executor,
  now = new Date(),
): Promise<ManualStatsMaintenanceResult> {
  return withTransaction(db, (tx) => runManualStatsMaintenanceInTransaction(tx, now));
}

async function runManualStatsMaintenanceInTransaction(
  db: Executor,
  now: Date,
): Promise<ManualStatsMaintenanceResult> {
  const thresholds = await getSetting(db, "sync.stalenessThresholds");
  const staleBefore = new Date(now.getTime() - thresholds.manualDays * DAY_MS);
  const staleCandidates = await db
    .select({
      accountId: schema.platformSyncState.externalAccountId,
      studentId: schema.externalAccount.studentId,
    })
    .from(schema.platformSyncState)
    .innerJoin(
      schema.externalAccount,
      eq(schema.externalAccount.id, schema.platformSyncState.externalAccountId),
    )
    .innerJoin(
      schema.codingMetricsCurrent,
      and(
        eq(schema.codingMetricsCurrent.studentId, schema.externalAccount.studentId),
        eq(schema.codingMetricsCurrent.platform, schema.externalAccount.platform),
        eq(schema.codingMetricsCurrent.source, "manual"),
      ),
    )
    .where(
      and(
        eq(schema.externalAccount.active, true),
        eq(schema.platformSyncState.status, "manual_verified"),
        lte(schema.platformSyncState.lastSuccessAt, staleBefore),
      ),
    );
  if (staleCandidates.length) {
    await db
      .update(schema.platformSyncState)
      .set({ status: "stale" })
      .where(
        inArray(
          schema.platformSyncState.externalAccountId,
          staleCandidates.map((row) => row.accountId),
        ),
      );
    for (const candidate of staleCandidates) await enqueueStudentRecompute(candidate.studentId, db);
  }

  const reminderBefore = new Date(now.getTime() - 30 * DAY_MS);
  const candidates = await db
    .select({
      userId: schema.student.userId,
      studentId: schema.student.id,
      platform: schema.externalAccount.platform,
      lastVerifiedAt: schema.codingMetricsCurrent.asOf,
    })
    .from(schema.codingMetricsCurrent)
    .innerJoin(
      schema.externalAccount,
      and(
        eq(schema.externalAccount.studentId, schema.codingMetricsCurrent.studentId),
        eq(schema.externalAccount.platform, schema.codingMetricsCurrent.platform),
        eq(schema.externalAccount.active, true),
      ),
    )
    .innerJoin(schema.student, eq(schema.student.id, schema.codingMetricsCurrent.studentId))
    .where(
      and(
        eq(schema.codingMetricsCurrent.source, "manual"),
        lte(schema.codingMetricsCurrent.asOf, reminderBefore),
      ),
    );
  let remindersCreated = 0;
  for (const candidate of candidates) {
    if (!candidate.userId || !["leetcode", "codechef", "gfg"].includes(candidate.platform))
      continue;
    const platform = candidate.platform as "leetcode" | "codechef" | "gfg";
    const days = Math.max(
      0,
      Math.floor((now.getTime() - candidate.lastVerifiedAt.getTime()) / DAY_MS),
    );
    const bucket = Math.floor(days / 30);
    const eventKey = `manual_stats.reminder:${candidate.studentId}:${platform}:${bucket}`;
    const [existing] = await db
      .select({ id: schema.notification.id })
      .from(schema.notification)
      .where(eq(schema.notification.eventKey, eventKey))
      .limit(1);
    if (existing) continue;
    await createNotification(db, {
      userId: candidate.userId,
      kind: "manual_stats.reminder",
      eventKey,
      payload: {
        title: `Update your ${platformLabel(platform)} stats`,
        message: `Your ${platformLabel(platform)} stats were last verified ${days} days ago.`,
        href: "/app/me/profile",
      },
    });
    remindersCreated += 1;
  }
  return { markedStale: staleCandidates.length, remindersCreated };
}

export const manualStatsMaintenanceJob: JobDefinition<z.output<typeof reminderSchema>> = {
  name: "sync.manual_stats.maintenance",
  schema: reminderSchema,
  singletonKey: () => "sync.manual_stats.maintenance",
  schedule: { cron: "15 9 * * *", data: { kind: "manual_stats_maintenance" } },
  handler: async (_data, context) => {
    const result = await runManualStatsMaintenance(context.db);
    return { markedStale: result.markedStale, remindersCreated: result.remindersCreated };
  },
};
