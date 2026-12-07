import { describe, expect, it } from "vitest";

import { FreshAuthRequiredError, isFreshAuth, requireFreshAuth } from "./fresh-auth";
import { isMfaSatisfied, MfaRequiredError, requireMfaSatisfied } from "./mfa";

describe("isFreshAuth and requireFreshAuth", () => {
  const t0 = new Date("2026-11-27T10:00:00.000Z");

  it("allows sessions established strictly within maxAgeMin (default 15)", () => {
    const within = new Date("2026-11-27T10:14:59.999Z");
    expect(isFreshAuth({ createdAt: t0, reauthAt: null }, 15, within)).toBe(true);
    expect(() => requireFreshAuth({ createdAt: t0, reauthAt: null }, 15, within)).not.toThrow();
  });

  it("rejects at the exact 15-minute boundary and beyond when not re-authenticated", () => {
    const exact = new Date("2026-11-27T10:15:00.000Z");
    const later = new Date("2026-11-27T10:20:00.000Z");

    expect(isFreshAuth({ createdAt: t0, reauthAt: null }, 15, exact)).toBe(false);
    expect(isFreshAuth({ createdAt: t0 }, 15, later)).toBe(false);
    expect(() => requireFreshAuth({ createdAt: t0 }, 15, exact)).toThrow(FreshAuthRequiredError);
  });

  it("uses reauthAt when fresher than createdAt without mutating createdAt", () => {
    const reauthAt = new Date("2026-11-27T10:25:00.000Z");
    const insideReauth = new Date("2026-11-27T10:39:00.000Z");
    const expiredReauth = new Date("2026-11-27T10:40:00.000Z");

    expect(isFreshAuth({ createdAt: t0, reauthAt }, 15, insideReauth)).toBe(true);
    expect(() => requireFreshAuth({ createdAt: t0, reauthAt }, 15, insideReauth)).not.toThrow();
    expect(isFreshAuth({ createdAt: t0, reauthAt }, 15, expiredReauth)).toBe(false);
    expect(() => requireFreshAuth({ createdAt: t0, reauthAt }, 15, expiredReauth)).toThrow(
      FreshAuthRequiredError,
    );
  });

  it("supports custom maxAgeMin and rejects null/undefined sessions or invalid maxAgeMin", () => {
    const twoMinLater = new Date("2026-11-27T10:02:00.000Z");
    expect(isFreshAuth({ createdAt: t0 }, 5, twoMinLater)).toBe(true);
    expect(isFreshAuth({ createdAt: t0 }, 1, twoMinLater)).toBe(false);

    expect(isFreshAuth(null, 15, t0)).toBe(false);
    expect(isFreshAuth(undefined, 15, t0)).toBe(false);
    expect(() => requireFreshAuth(null, 15, t0)).toThrow(FreshAuthRequiredError);

    expect(() => isFreshAuth({ createdAt: t0 }, 0, t0)).toThrow(RangeError);
    expect(() => isFreshAuth({ createdAt: t0 }, -5, t0)).toThrow(RangeError);
    expect(() => isFreshAuth({ createdAt: t0 }, Number.NaN, t0)).toThrow(RangeError);
  });
});

describe("requireMfaSatisfied", () => {
  it("allows non-super-admin users without TOTP", () => {
    expect(isMfaSatisfied({ twoFactorEnabled: false, grants: [] })).toBe(true);
    expect(
      isMfaSatisfied({
        twoFactorEnabled: false,
        grants: [{ role: "campus_admin", revokedAt: null }],
      }),
    ).toBe(true);
    expect(() =>
      requireMfaSatisfied({
        twoFactorEnabled: false,
        grants: [{ role: "super_admin", revokedAt: new Date() }],
      }),
    ).not.toThrow();
  });

  it("requires TOTP for active super_admin grants", () => {
    expect(
      isMfaSatisfied({
        twoFactorEnabled: false,
        grants: [{ role: "super_admin", revokedAt: null }],
      }),
    ).toBe(false);
    expect(() =>
      requireMfaSatisfied({
        twoFactorEnabled: false,
        grants: [{ role: "super_admin", revokedAt: null }],
      }),
    ).toThrow(MfaRequiredError);
    expect(() => requireMfaSatisfied({ twoFactorEnabled: false, isSuperAdmin: true })).toThrow(
      MfaRequiredError,
    );
    expect(() =>
      requireMfaSatisfied({
        twoFactorEnabled: true,
        grants: [{ role: "super_admin", revokedAt: null }],
      }),
    ).not.toThrow();
  });
});
