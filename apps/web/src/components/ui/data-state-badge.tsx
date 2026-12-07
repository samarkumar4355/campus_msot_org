"use client";

import {
  DATA_STATE_UI,
  DATA_STATES,
  dataStateLabel,
  type DataState,
  type DataStateSeverity,
} from "@campus-msot/integrations";

import { LockIcon, MinusCircleIcon } from "./icons";
import { StatusChip, type StatusTone } from "./status-chip";
import { Tooltip } from "./tooltip";

import { formatAbsolute, formatRelative, formatShortDate } from "@/lib/format-time";

/** Data states and their words/rules come from one shared mapping (plan.md §12.6, Prompt 11.3). */
export { DATA_STATES, type DataState };

/** Visual tone per shared severity. */
const TONE: Record<DataStateSeverity, StatusTone> = {
  neutral: "state-not-linked",
  pending: "state-pending",
  ok: "state-ok",
  warning: "state-stale",
  error: "state-failed",
};

const ICONS = { lock: LockIcon, minus: MinusCircleIcon } as const;

export interface DataStateBadgeProps {
  state: DataState;
  /**
   * The relevant time: last successful update (ok, stale, fetch_failed) or verification time
   * (manual_verified). Shown relatively, with the absolute IST time in a tooltip.
   */
  at?: Date | string | null;
  /** fetch_failed: why the latest attempt failed (shown in the tooltip). */
  reason?: string;
  /** For tests and server-computed views; defaults to the current time. */
  now?: Date;
  size?: "sm" | "md";
  className?: string;
}

function label(
  state: DataState,
  at: Date | string | null | undefined,
  now: Date | undefined,
): string {
  if (!at) return dataStateLabel(state);
  return dataStateLabel(state, { relative: formatRelative(at, now), date: formatShortDate(at) });
}

function tooltipText(state: DataState, at: Date | string | null | undefined, reason?: string) {
  const parts: string[] = [];
  if (state === "fetch_failed" && reason) parts.push(`Reason: ${reason}`);
  if (at) {
    parts.push(
      state === "manual_verified"
        ? `Verified ${formatAbsolute(at)}`
        : `Last updated ${formatAbsolute(at)}`,
    );
  }
  return parts.join(" · ");
}

export function DataStateBadge({
  state,
  at,
  reason,
  now,
  size = "md",
  className,
}: DataStateBadgeProps) {
  const text = label(state, at, now);
  const details = tooltipText(state, at, reason);
  const chip = (
    <StatusChip
      tone={TONE[DATA_STATE_UI[state].severity]}
      icon={DATA_STATE_UI[state].icon ? ICONS[DATA_STATE_UI[state].icon] : undefined}
      size={size}
      className={className}
    >
      {/* Relative time depends on the clock, so server and client text may differ by a minute. */}
      <span suppressHydrationWarning>{text}</span>
      {details ? <span className="sr-only"> ({details})</span> : null}
    </StatusChip>
  );
  if (!details) return <span data-state={state}>{chip}</span>;
  return (
    <Tooltip content={details}>
      {/* Focusable so keyboard users can open the tooltip; the details are also in sr-only text. */}
      <span data-state={state} tabIndex={0} className="inline-flex rounded-full">
        {chip}
      </span>
    </Tooltip>
  );
}
