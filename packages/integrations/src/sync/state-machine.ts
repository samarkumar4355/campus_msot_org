/**
 * Sync-state transitions for one linked account (Prompt 11.3; plan.md §12.6, §12.7). Pure: the
 * persistence service in `@campus-msot/core/sync` loads the current row, calls these functions,
 * and writes what they return.
 *
 * Rules:
 * - A success replaces the metrics. Fields the platform did not report are NULL, never 0.
 * - A failure only updates the state row: the last good metrics and `lastSuccessAt` are kept.
 * - `ok` becomes `stale` once `lastSuccessAt` is older than the threshold from settings
 *   (API: 72 h, manual: 45 days by default). `fetch_failed` keeps its own state but the badge still
 *   tells whether the kept values are stale.
 * - Manual states (Phase 14) are never changed by API results.
 */
import {
  CODING_METRIC_KEYS,
  type AdapterErrorCode,
  type AdapterResult,
  type CodingMetrics,
  type FieldAvailability,
} from "../adapters/types";

export const SYNC_STATUSES = [
  "pending_first_sync",
  "ok",
  "stale",
  "fetch_failed",
  "not_found",
  "private",
  "not_available",
  "manual_pending",
  "manual_verified",
] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export interface SyncStateRow {
  readonly status: SyncStatus;
  readonly lastAttemptAt: Date | null;
  readonly lastSuccessAt: Date | null;
  readonly nextDueAt: Date | null;
  readonly consecutiveFailures: number;
  /** An `AdapterErrorCode` for failures, `null` otherwise. Never raw upstream text. */
  readonly failureReason: AdapterErrorCode | null;
  readonly adapterVersion: string | null;
}

export interface StalenessThresholds {
  readonly apiHours: number;
  readonly manualDays: number;
}

export interface TransitionContext {
  readonly now: Date;
  /** Regular re-sync interval for this platform (settings `sync.cadenceHours`). */
  readonly cadenceHours: number;
  readonly adapterVersion: string;
}

/** Metrics to store: every key present, `null` = not available (never 0 for missing). */
export type StoredMetrics = { readonly [K in keyof CodingMetrics]: CodingMetrics[K] | null };

export interface TransitionResult {
  readonly state: SyncStateRow;
  /** `null` = leave `coding_metrics_current` untouched (failures keep the last good data). */
  readonly metrics: {
    readonly values: StoredMetrics;
    readonly availability: Record<string, FieldAvailability>;
    readonly asOf: Date;
  } | null;
}

const HOUR = 3_600_000;
const MAX_FAILURE_BACKOFF_HOURS = 24;

/** A newly linked account (or a changed handle): never fetched yet. */
export function initialSyncState(now: Date): SyncStateRow {
  return {
    status: "pending_first_sync",
    lastAttemptAt: null,
    lastSuccessAt: null,
    nextDueAt: now,
    consecutiveFailures: 0,
    failureReason: null,
    adapterVersion: null,
  };
}

/**
 * Normalise an adapter's data to stored metrics. A value counts only when it is a finite number
 * (or a non-empty string for `rankTitle`) and its availability is `ok`; everything else is NULL.
 */
export function toStoredMetrics(
  data: Partial<CodingMetrics>,
  availability: Partial<Record<keyof CodingMetrics, FieldAvailability>>,
): { values: StoredMetrics; availability: Record<string, FieldAvailability> } {
  const values: Record<string, number | string | null> = {};
  const fieldAvailability: Record<string, FieldAvailability> = {};
  for (const key of CODING_METRIC_KEYS) {
    const raw = data[key];
    const declared = availability[key];
    const present =
      key === "rankTitle" || key === "maxRankTitle"
        ? typeof raw === "string" && raw.trim() !== ""
        : typeof raw === "number" && Number.isFinite(raw);
    if (present && (declared === undefined || declared === "ok")) {
      values[key] =
        key === "rankTitle" || key === "maxRankTitle"
          ? (raw as string).trim()
          : Math.trunc(raw as number);
      fieldAvailability[key] = "ok";
    } else {
      values[key] = null;
      fieldAvailability[key] = declared === "private" ? "private" : "not_available";
    }
  }
  return { values: values as unknown as StoredMetrics, availability: fieldAvailability };
}

function failureBackoffHours(failures: number, cadenceHours: number): number {
  // 30 min, 1 h, 2 h, … capped at the cadence (and at 24 h).
  return Math.min(cadenceHours, MAX_FAILURE_BACKOFF_HOURS, 0.5 * 2 ** Math.max(0, failures - 1));
}

/** Apply one adapter result (plan.md §12.6). */
export function applyAdapterResult(
  previous: SyncStateRow | null,
  result: AdapterResult<CodingMetrics>,
  ctx: TransitionContext,
): TransitionResult {
  const prev = previous ?? initialSyncState(ctx.now);
  if (prev.status === "manual_pending" || prev.status === "manual_verified") {
    // Manual-mode accounts are not synced from an API; ignore the result.
    return { state: prev, metrics: null };
  }

  if (result.ok) {
    const stored = toStoredMetrics(result.data, result.availability);
    const statuses = Object.values(stored.availability);
    const status: SyncStatus = statuses.every((a) => a === "private")
      ? "private"
      : statuses.every((a) => a === "not_available")
        ? "not_available"
        : "ok";
    return {
      state: {
        status,
        lastAttemptAt: ctx.now,
        lastSuccessAt: ctx.now,
        nextDueAt: new Date(ctx.now.getTime() + ctx.cadenceHours * HOUR),
        consecutiveFailures: 0,
        failureReason: null,
        adapterVersion: ctx.adapterVersion,
      },
      metrics: { ...stored, asOf: result.fetchedAt },
    };
  }

  const failures = prev.consecutiveFailures + 1;
  let nextDueMs: number;
  if (result.error === "rate_limited" && result.retryAfter !== undefined) {
    nextDueMs = ctx.now.getTime() + Math.max(60, result.retryAfter) * 1000;
  } else if (result.error === "not_found") {
    nextDueMs = ctx.now.getTime() + MAX_FAILURE_BACKOFF_HOURS * HOUR;
  } else {
    nextDueMs = ctx.now.getTime() + failureBackoffHours(failures, ctx.cadenceHours) * HOUR;
  }
  return {
    state: {
      status: result.error === "not_found" ? "not_found" : "fetch_failed",
      lastAttemptAt: ctx.now,
      // The last good data stays, and so does the time it was fetched.
      lastSuccessAt: prev.lastSuccessAt,
      nextDueAt: new Date(nextDueMs),
      consecutiveFailures: failures,
      failureReason: result.error,
      adapterVersion: ctx.adapterVersion,
    },
    metrics: null,
  };
}

/** Has this success aged past the staleness threshold? */
export function isStale(
  lastSuccessAt: Date | null,
  source: "api" | "manual",
  thresholds: StalenessThresholds,
  now: Date,
): boolean {
  if (!lastSuccessAt) return false;
  const limitMs =
    source === "manual" ? thresholds.manualDays * 24 * HOUR : thresholds.apiHours * HOUR;
  return now.getTime() - lastSuccessAt.getTime() > limitMs;
}

/**
 * Periodic sweep: `ok` → `stale` when the last success is older than the API threshold. Manual
 * rows keep their status; their staleness is derived for display (`deriveDataState`).
 */
export function applyStalenessSweep(
  row: SyncStateRow,
  thresholds: StalenessThresholds,
  now: Date,
): SyncStateRow {
  if (row.status === "ok" && isStale(row.lastSuccessAt, "api", thresholds, now)) {
    return { ...row, status: "stale" };
  }
  return row;
}
