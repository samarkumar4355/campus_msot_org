/**
 * Sync persistence (Prompt 11.3; plan.md §9.5, §12.6). The worker calls these after an adapter
 * run; the state transitions themselves are the pure functions in `@campus-msot/integrations`.
 *
 * - `ensureSyncState`: a linked account starts as `pending_first_sync`.
 * - `recordAdapterResult`: applies one result. A success replaces `coding_metrics_current`
 *   (unreported fields NULL, never 0) and keeps a weekly history row. A failure only updates the
 *   sync row; the last good metrics and `last_success_at` stay.
 * - `sweepStaleSyncStates`: `ok` → `stale` past the API threshold from settings.
 * - `recordCanaryOutcome` / `listAdapterHealth`: the adapter `degraded` flag (plan.md §12.7).
 */
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";
import {
  applyAdapterResult,
  type AdapterErrorCode,
  type AdapterResult,
  type CanaryOutcome,
  type CodingMetrics,
  type Platform,
  type StoredMetrics,
  type SyncStateRow,
} from "@campus-msot/integrations";

import { enqueueStudentRecompute } from "../scoring/recompute";
import { getSetting } from "../settings";

const {
  adapterHealth,
  codingMetricsCurrent,
  codingMetricsHistory,
  externalAccount,
  platformSyncState,
} = schema;

const HISTORY_INTERVAL_MS = 7 * 24 * 3_600_000;
/** Platforms without an entry in `sync.cadenceHours` re-sync daily (only GitHub/Codeforces sync now). */
const DEFAULT_CADENCE_HOURS = 24;

async function cadenceHoursFor(db: Executor, platform: Platform): Promise<number> {
  const cadence = await getSetting(db, "sync.cadenceHours");
  return platform === "github" || platform === "codeforces"
    ? cadence[platform]
    : DEFAULT_CADENCE_HOURS;
}

/** LeetCode problem points (plan.md §11.4): only when all three counts are known. */
export function deriveProblemPoints(values: StoredMetrics): number | null {
  const { solvedEasy, solvedMedium, solvedHard } = values;
  if (solvedEasy === null || solvedMedium === null || solvedHard === null) return null;
  return solvedEasy + solvedMedium * 2 + solvedHard * 3;
}

function toRow(row: typeof platformSyncState.$inferSelect): SyncStateRow {
  return {
    status: row.status,
    lastAttemptAt: row.lastAttemptAt,
    lastSuccessAt: row.lastSuccessAt,
    nextDueAt: row.nextDueAt,
    consecutiveFailures: row.consecutiveFailures,
    failureReason: row.failureReason as AdapterErrorCode | null,
    adapterVersion: row.adapterVersion,
  };
}

/** A newly linked account starts as `pending_first_sync` (idempotent). */
export async function ensureSyncState(
  db: Executor,
  externalAccountId: string,
  now: Date = new Date(),
): Promise<void> {
  await db
    .insert(platformSyncState)
    .values({ externalAccountId, status: "pending_first_sync", nextDueAt: now })
    .onConflictDoNothing();
}

export type RecordResultOutcome =
  | { readonly recorded: true; readonly state: SyncStateRow; readonly metricsWritten: boolean }
  /** The account was unlinked or replaced while the fetch ran: nothing is written. */
  | {
      readonly recorded: false;
      readonly reason: "account_inactive" | "account_missing" | "attempt_superseded";
    };

/** Apply one adapter result for one account, in one transaction. */
export async function recordAdapterResult(
  db: Executor,
  input: {
    readonly externalAccountId: string;
    readonly result: AdapterResult<CodingMetrics>;
    readonly adapterVersion: string;
    readonly now?: Date;
  },
): Promise<RecordResultOutcome> {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const [account] = await tx
      .select({
        id: externalAccount.id,
        studentId: externalAccount.studentId,
        platform: externalAccount.platform,
        active: externalAccount.active,
      })
      .from(externalAccount)
      .where(eq(externalAccount.id, input.externalAccountId))
      .for("update")
      .limit(1);
    if (!account) return { recorded: false, reason: "account_missing" } as const;
    if (!account.active) return { recorded: false, reason: "account_inactive" } as const;

    const [current] = await tx
      .select()
      .from(platformSyncState)
      .where(eq(platformSyncState.externalAccountId, account.id))
      .for("update")
      .limit(1);
    if (current?.lastAttemptAt && current.lastAttemptAt.getTime() > now.getTime()) {
      return { recorded: false, reason: "attempt_superseded" } as const;
    }
    const transition = applyAdapterResult(current ? toRow(current) : null, input.result, {
      now,
      cadenceHours: await cadenceHoursFor(tx, account.platform),
      adapterVersion: input.adapterVersion,
    });

    const state = transition.state;
    await tx
      .insert(platformSyncState)
      .values({ externalAccountId: account.id, ...state })
      .onConflictDoUpdate({ target: platformSyncState.externalAccountId, set: { ...state } });

    if (!transition.metrics) {
      await enqueueStudentRecompute(account.studentId, tx);
      return { recorded: true, state, metricsWritten: false } as const;
    }

    const metrics = {
      ...transition.metrics.values,
      problemPoints: deriveProblemPoints(transition.metrics.values),
      fieldAvailability: transition.metrics.availability,
      source: "api" as const,
      verifiedBy: null,
      asOf: transition.metrics.asOf,
    };
    await tx
      .insert(codingMetricsCurrent)
      .values({ studentId: account.studentId, platform: account.platform, ...metrics })
      .onConflictDoUpdate({
        target: [codingMetricsCurrent.studentId, codingMetricsCurrent.platform],
        set: metrics,
      });

    // Weekly trend row (plan.md §9.5): at most one per 7 days per student and platform.
    const [lastHistory] = await tx
      .select({ capturedAt: codingMetricsHistory.capturedAt })
      .from(codingMetricsHistory)
      .where(
        and(
          eq(codingMetricsHistory.studentId, account.studentId),
          eq(codingMetricsHistory.platform, account.platform),
        ),
      )
      .orderBy(desc(codingMetricsHistory.capturedAt))
      .limit(1);
    if (!lastHistory || now.getTime() - lastHistory.capturedAt.getTime() >= HISTORY_INTERVAL_MS) {
      await tx.insert(codingMetricsHistory).values({
        studentId: account.studentId,
        platform: account.platform,
        ...metrics,
        capturedAt: now,
      });
    }
    await enqueueStudentRecompute(account.studentId, tx);
    return { recorded: true, state, metricsWritten: true } as const;
  });
}

/** `ok` → `stale` once the last success is older than `sync.stalenessThresholds.apiHours`. */
export async function sweepStaleSyncStates(
  db: Executor = getDb(),
  now: Date = new Date(),
): Promise<number> {
  const { apiHours } = await getSetting(db, "sync.stalenessThresholds");
  const cutoff = new Date(now.getTime() - apiHours * 3_600_000);
  const updated = await db
    .update(platformSyncState)
    .set({ status: "stale" })
    .where(and(eq(platformSyncState.status, "ok"), lt(platformSyncState.lastSuccessAt, cutoff)))
    .returning({ id: platformSyncState.externalAccountId });
  if (updated.length) {
    const accounts = await db
      .select({ studentId: externalAccount.studentId })
      .from(externalAccount)
      .where(
        inArray(
          externalAccount.id,
          updated.map((row) => row.id),
        ),
      );
    for (const account of accounts) await enqueueStudentRecompute(account.studentId, db);
  }
  return updated.length;
}

/** Record a canary run: failure → `degraded` with the reason; success clears it. */
export async function recordCanaryOutcome(
  db: Executor,
  platform: Platform,
  outcome: CanaryOutcome,
): Promise<void> {
  const values = outcome.ok
    ? {
        degraded: false,
        lastCanaryAt: outcome.checkedAt,
        lastCanaryOkAt: outcome.checkedAt,
        failureReason: null,
      }
    : { degraded: true, lastCanaryAt: outcome.checkedAt, failureReason: outcome.reason };
  await db
    .insert(adapterHealth)
    .values({ platform, ...values })
    .onConflictDoUpdate({ target: adapterHealth.platform, set: values });
}

export type AdapterHealthView = typeof adapterHealth.$inferSelect;

export async function listAdapterHealth(db: Executor = getDb()): Promise<AdapterHealthView[]> {
  return db
    .select()
    .from(adapterHealth)
    .orderBy(sql`${adapterHealth.platform}`);
}
