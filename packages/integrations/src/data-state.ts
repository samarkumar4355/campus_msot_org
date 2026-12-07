/**
 * One DataState → UI mapping (Prompt 11.3; plan.md §12.6), shared by the worker, the DAL and the
 * `DataStateBadge` component so every surface shows the same words for the same state.
 */
import {
  isStale,
  SYNC_STATUSES,
  type StalenessThresholds,
  type SyncStatus,
} from "./sync/state-machine";

import type { AdapterErrorCode } from "./adapters/types";

export const DATA_STATES = ["not_linked", ...SYNC_STATUSES] as const;
export type DataState = (typeof DATA_STATES)[number];

export type DataStateSeverity = "neutral" | "pending" | "ok" | "warning" | "error";

export interface DataStateUi {
  readonly severity: DataStateSeverity;
  /** Whether stored values are shown next to the badge (last good values for failures). */
  readonly showsValues: boolean;
  /** Whether the values may feed scoring (plan.md §12.6: self-reported pending never counts). */
  readonly countsForScoring: boolean;
  readonly icon?: "lock" | "minus";
}

export const DATA_STATE_UI: Readonly<Record<DataState, DataStateUi>> = {
  not_linked: { severity: "neutral", showsValues: false, countsForScoring: false },
  pending_first_sync: { severity: "pending", showsValues: false, countsForScoring: false },
  ok: { severity: "ok", showsValues: true, countsForScoring: true },
  stale: { severity: "warning", showsValues: true, countsForScoring: true },
  fetch_failed: { severity: "error", showsValues: true, countsForScoring: true },
  not_found: { severity: "error", showsValues: false, countsForScoring: false },
  private: { severity: "neutral", showsValues: false, countsForScoring: false, icon: "lock" },
  not_available: {
    severity: "neutral",
    showsValues: false,
    countsForScoring: false,
    icon: "minus",
  },
  manual_pending: { severity: "pending", showsValues: true, countsForScoring: false },
  manual_verified: { severity: "ok", showsValues: true, countsForScoring: true },
};

/** Badge text (plan.md §12.6). `relative` is e.g. "3 hours ago"; `date` e.g. "12 Nov". */
export function dataStateLabel(
  state: DataState,
  time: { readonly relative?: string; readonly date?: string } = {},
): string {
  switch (state) {
    case "not_linked":
      return "Not linked";
    case "pending_first_sync":
      return "Syncing…";
    case "ok":
      return time.relative ? `Updated ${time.relative}` : "Up to date";
    case "stale":
      return time.relative ? `Stale: updated ${time.relative}` : "Stale";
    case "fetch_failed":
      return "Couldn't refresh";
    case "not_found":
      return "Profile not found: check your handle";
    case "private":
      return "Private on platform";
    case "not_available":
      return "Not available";
    case "manual_pending":
      return "Self-reported · pending";
    case "manual_verified":
      return time.date ? `Verified by campus team on ${time.date}` : "Verified by campus team";
  }
}

/** Human reason for a failed refresh (shown in the badge tooltip). Never raw upstream text. */
export const FAILURE_REASON_LABELS: Readonly<Record<AdapterErrorCode, string>> = {
  not_found: "The platform has no profile with this handle.",
  rate_limited: "The platform asked us to slow down; we will retry automatically.",
  upstream_error: "The platform did not respond correctly; we will retry automatically.",
  blocked: "The platform blocked the request (e.g. a bot check); we will retry later.",
  schema_changed: "The platform changed its data format; Mirai HQ has been alerted.",
};

export interface DerivedDataState {
  readonly state: DataState;
  /** Last successful update (or verification) time, for the badge. */
  readonly at: Date | null;
  readonly reason: string | null;
}

/**
 * What a reader should show for one platform of one student, from the stored sync row. `ok` and
 * `manual_verified` turn into `stale` once older than the thresholds from settings.
 */
export function deriveDataState(input: {
  readonly linked: boolean;
  readonly sync: {
    readonly status: SyncStatus;
    readonly lastSuccessAt: Date | null;
    readonly failureReason: AdapterErrorCode | null;
  } | null;
  readonly thresholds: StalenessThresholds;
  readonly now: Date;
}): DerivedDataState {
  if (!input.linked) return { state: "not_linked", at: null, reason: null };
  const sync = input.sync;
  if (!sync) return { state: "pending_first_sync", at: null, reason: null };
  const at = sync.lastSuccessAt;
  if (
    (sync.status === "ok" && isStale(at, "api", input.thresholds, input.now)) ||
    (sync.status === "manual_verified" && isStale(at, "manual", input.thresholds, input.now))
  ) {
    return { state: "stale", at, reason: null };
  }
  if (sync.status === "fetch_failed") {
    return {
      state: "fetch_failed",
      at,
      reason: sync.failureReason ? FAILURE_REASON_LABELS[sync.failureReason] : null,
    };
  }
  return { state: sync.status, at, reason: null };
}
