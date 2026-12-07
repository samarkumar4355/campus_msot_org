import { describe, expect, it } from "vitest";

import { formatAbsolute, formatRelative, formatShortDate, toDate } from "./format-time";

const now = new Date("2026-11-27T08:35:00Z"); // 14:05 IST

describe("formatRelative", () => {
  it.each([
    ["2026-11-27T08:34:30Z", "just now"],
    ["2026-11-27T08:30:00Z", "5 minutes ago"],
    ["2026-11-27T05:35:00Z", "3 hours ago"],
    ["2026-11-26T08:35:00Z", "yesterday"],
    ["2026-11-22T08:35:00Z", "5 days ago"],
    ["2026-11-13T08:35:00Z", "2 weeks ago"],
    ["2026-08-27T08:35:00Z", "3 months ago"],
    ["2024-11-27T08:35:00Z", "2 years ago"],
    ["2026-11-27T10:35:00Z", "in 2 hours"],
  ])("%s → %s", (at, expected) => {
    expect(formatRelative(at, now)).toBe(expected);
  });
});

describe("absolute formats", () => {
  it("formats in IST regardless of the host time zone", () => {
    expect(formatAbsolute(now)).toBe("27 Nov 2026, 2:05 pm IST");
    expect(formatShortDate("2026-11-12T20:00:00Z")).toBe("13 Nov"); // 01:30 IST next day
  });

  it("rejects invalid dates", () => {
    expect(() => toDate("not a date")).toThrow(RangeError);
  });
});
