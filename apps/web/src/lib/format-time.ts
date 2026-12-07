/**
 * Date formatting for status UI. Absolute times are shown in India Standard Time with an explicit
 * "IST" suffix (the portal's audience; plan.md §1), so server and client render identical text.
 */
const TIME_ZONE = "Asia/Kolkata";

const absoluteFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: TIME_ZONE,
});

const shortDateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: TIME_ZONE,
});

const relativeFormat = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function toDate(value: Date | string | number): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError(`Invalid date: ${String(value)}`);
  return date;
}

/** "27 Nov 2026, 2:05 pm IST" */
export function formatAbsolute(value: Date | string | number): string {
  return `${absoluteFormat.format(toDate(value))} IST`;
}

/** "12 Nov" */
export function formatShortDate(value: Date | string | number): string {
  return shortDateFormat.format(toDate(value));
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "5 days ago". Future times read "in …". */
export function formatRelative(value: Date | string | number, now: Date = new Date()): string {
  const seconds = Math.round((toDate(value).getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return "just now";
  for (const [unit, size] of UNITS) {
    if (abs >= size) return relativeFormat.format(Math.trunc(seconds / size), unit);
  }
  return relativeFormat.format(Math.sign(seconds), "minute");
}
