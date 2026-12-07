import { describe, expect, it } from "vitest";

import { SESSION_POLICY } from "./policy";
import { enforceAdminSessionLimits, type GrantState } from "./session-limits";

const HOUR = 3_600_000;
const MIN = 60_000;
const signIn = new Date("2026-11-27T08:00:00Z");
const at = (ms: number) => new Date(signIn.getTime() + ms);

const activeAdmin: GrantState[] = [{ role: "campus_admin", revokedAt: null }];

describe("enforceAdminSessionLimits (12 h absolute, 2 h idle)", () => {
  it("uses the plan.md §10.1 limits", () => {
    expect(SESSION_POLICY.adminAbsoluteMs).toBe(12 * HOUR);
    expect(SESSION_POLICY.adminIdleMs).toBe(2 * HOUR);
  });

  it("does not limit users without an active grant (students keep the 7-day session)", () => {
    const session = { createdAt: signIn, lastActiveAt: at(1 * MIN) };
    expect(enforceAdminSessionLimits(session, [], at(6 * 24 * HOUR))).toEqual({
      ok: true,
      limited: false,
    });
    const revoked: GrantState[] = [{ role: "campus_admin", revokedAt: at(-HOUR) }];
    expect(enforceAdminSessionLimits(session, revoked, at(6 * 24 * HOUR))).toEqual({
      ok: true,
      limited: false,
    });
  });

  it("allows an active admin session within both limits", () => {
    const session = { createdAt: signIn, lastActiveAt: at(10 * HOUR) };
    expect(enforceAdminSessionLimits(session, activeAdmin, at(11 * HOUR))).toEqual({
      ok: true,
      limited: true,
    });
  });

  it("expires exactly at 12 h after sign-in, even when active", () => {
    const session = { createdAt: signIn, lastActiveAt: at(12 * HOUR - MIN) };
    expect(enforceAdminSessionLimits(session, activeAdmin, at(12 * HOUR - 1)).ok).toBe(true);
    expect(enforceAdminSessionLimits(session, activeAdmin, at(12 * HOUR))).toEqual({
      ok: false,
      reason: "absolute_timeout",
    });
  });

  it("expires exactly at 2 h of inactivity", () => {
    const session = { createdAt: signIn, lastActiveAt: at(3 * HOUR) };
    expect(enforceAdminSessionLimits(session, activeAdmin, at(5 * HOUR - 1)).ok).toBe(true);
    expect(enforceAdminSessionLimits(session, activeAdmin, at(5 * HOUR))).toEqual({
      ok: false,
      reason: "idle_timeout",
    });
  });

  it("measures idleness from sign-in when no activity was recorded", () => {
    const session = { createdAt: signIn, lastActiveAt: null };
    expect(enforceAdminSessionLimits(session, activeAdmin, at(2 * HOUR))).toEqual({
      ok: false,
      reason: "idle_timeout",
    });
  });

  it("reports the absolute limit first when both are exceeded", () => {
    const session = { createdAt: signIn, lastActiveAt: at(HOUR) };
    expect(enforceAdminSessionLimits(session, activeAdmin, at(13 * HOUR))).toEqual({
      ok: false,
      reason: "absolute_timeout",
    });
  });

  it("applies to every staff grant: super_admin and content_editor too", () => {
    const session = { createdAt: signIn, lastActiveAt: at(HOUR) };
    for (const role of ["super_admin", "content_editor"] as const) {
      const grants: GrantState[] = [
        { role: "campus_admin", revokedAt: at(-HOUR) },
        { role, revokedAt: null },
      ];
      expect(enforceAdminSessionLimits(session, grants, at(4 * HOUR))).toEqual({
        ok: false,
        reason: "idle_timeout",
      });
    }
  });

  it("defaults `now` to the current time", () => {
    const recent = new Date(Date.now() - MIN);
    expect(
      enforceAdminSessionLimits({ createdAt: recent, lastActiveAt: recent }, activeAdmin),
    ).toEqual({ ok: true, limited: true });
  });
});
