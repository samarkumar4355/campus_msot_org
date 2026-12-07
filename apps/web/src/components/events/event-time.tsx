"use client";

import { useSyncExternalStore } from "react";

import { formatAbsolute, toDate } from "@/lib/format-time";

export interface EventTimeRangeProps {
  readonly startsAt: Date | string;
  readonly endsAt: Date | string;
  readonly showLocal?: boolean;
}

const subscribeNoop = () => () => {};
const getClientMounted = () => true;
const getServerMounted = () => false;

function formatLocal(value: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(value);
}

/**
 * Renders event start/end times in IST identically across SSR and initial hydration, then
 * optionally appends the visitor's browser-local timezone on the client (P19-AC-3).
 */
export function EventTimeRange({ startsAt, endsAt, showLocal = true }: EventTimeRangeProps) {
  const mounted = useSyncExternalStore(subscribeNoop, getClientMounted, getServerMounted);
  const start = toDate(startsAt);
  const end = toDate(endsAt);
  const sameInstant = start.getTime() === end.getTime();

  const istText = sameInstant
    ? formatAbsolute(start)
    : `${formatAbsolute(start)} – ${formatAbsolute(end)}`;

  const localText =
    mounted && showLocal
      ? sameInstant
        ? formatLocal(start)
        : `${formatLocal(start)} – ${formatLocal(end)}`
      : null;

  return (
    <div className="flex flex-col gap-0.5 text-sm text-text-muted">
      <p>
        <span className="font-medium text-foreground">IST:</span>{" "}
        <time dateTime={start.toISOString()}>{istText}</time>
      </p>
      {localText ? (
        <p data-testid="event-local-time">
          <span className="font-medium text-foreground">Local:</span> {localText}
        </p>
      ) : null}
    </div>
  );
}
