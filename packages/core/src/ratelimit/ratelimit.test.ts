import { describe, expect, it } from "vitest";

import { consume, createMemoryRateLimitStore, fixedWindowBounds, hashRateLimitKey } from "./index";

describe("fixedWindowBounds", () => {
  it("aligns timestamps to fixed UTC window boundaries", () => {
    const windowSec = 900; // 15 min
    const t1 = new Date("2026-11-27T09:04:59.999Z");
    const t2 = new Date("2026-11-27T09:14:59.999Z");
    const t3 = new Date("2026-11-27T09:15:00.000Z");

    const b1 = fixedWindowBounds(t1, windowSec);
    const b2 = fixedWindowBounds(t2, windowSec);
    const b3 = fixedWindowBounds(t3, windowSec);

    expect(b1.windowStart.toISOString()).toBe("2026-11-27T09:00:00.000Z");
    expect(b1.expiresAt.toISOString()).toBe("2026-11-27T09:15:00.000Z");
    expect(b2.windowStart.getTime()).toBe(b1.windowStart.getTime());
    expect(b3.windowStart.toISOString()).toBe("2026-11-27T09:15:00.000Z");
    expect(b3.expiresAt.toISOString()).toBe("2026-11-27T09:30:00.000Z");
  });

  it("rejects non-positive or invalid windowSec / Date", () => {
    expect(() => fixedWindowBounds(new Date(), 0)).toThrow(RangeError);
    expect(() => fixedWindowBounds(new Date(), -60)).toThrow(RangeError);
    expect(() => fixedWindowBounds(new Date(), 1.5)).toThrow(RangeError);
    expect(() => fixedWindowBounds(new Date("invalid"), 60)).toThrow(RangeError);
  });
});

describe("hashRateLimitKey", () => {
  it("produces deterministic bounded keys without leaking the raw identifier", () => {
    const k1 = hashRateLimitKey("login-email", "student@mirai.test", "secret-key");
    const k2 = hashRateLimitKey("login-email", "student@mirai.test", "secret-key");
    const k3 = hashRateLimitKey("login-email", "other@mirai.test", "secret-key");
    const k4 = hashRateLimitKey("login-ip", "student@mirai.test", "secret-key");

    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1).not.toBe(k4);
    expect(k1).not.toContain("student@mirai.test");
    expect(k1).toMatch(/^login-email:[0-9a-f]{48}$/);
  });
});

describe("consume (fixed-window contract)", () => {
  it("allows up to `limit` hits, blocks subsequent hits, and resets in the next window", async () => {
    const store = createMemoryRateLimitStore();
    const key = hashRateLimitKey("login-email", "user@mirai.test");
    const windowSec = 900;
    const t0 = new Date("2026-11-27T09:01:30.000Z");

    for (let i = 1; i <= 5; i++) {
      const res = await consume(key, 5, windowSec, { store, now: t0 });
      expect(res).toEqual({
        allowed: true,
        limit: 5,
        remaining: 5 - i,
        resetAt: new Date("2026-11-27T09:15:00.000Z"),
        retryAfterSec: 0,
      });
    }

    const blocked = await consume(key, 5, windowSec, {
      store,
      now: new Date("2026-11-27T09:14:10.000Z"),
    });
    expect(blocked).toEqual({
      allowed: false,
      limit: 5,
      remaining: 0,
      resetAt: new Date("2026-11-27T09:15:00.000Z"),
      retryAfterSec: 50,
    });

    // Next fixed window opens cleanly.
    const nextWindow = await consume(key, 5, windowSec, {
      store,
      now: new Date("2026-11-27T09:15:00.000Z"),
    });
    expect(nextWindow).toEqual({
      allowed: true,
      limit: 5,
      remaining: 4,
      resetAt: new Date("2026-11-27T09:30:00.000Z"),
      retryAfterSec: 0,
    });
  });

  it("isolates buckets across distinct keys", async () => {
    const store = createMemoryRateLimitStore();
    const now = new Date("2026-11-27T09:00:00.000Z");

    await consume("k:a", 1, 60, { store, now });
    expect((await consume("k:a", 1, 60, { store, now })).allowed).toBe(false);
    expect((await consume("k:b", 1, 60, { store, now })).allowed).toBe(true);
  });

  it("prunes expired buckets without touching active ones", async () => {
    const store = createMemoryRateLimitStore();
    await consume("k:old", 3, 60, { store, now: new Date("2026-11-27T09:00:10.000Z") });
    await consume("k:new", 3, 60, { store, now: new Date("2026-11-27T09:05:10.000Z") });

    const pruned = await store.pruneExpired?.(new Date("2026-11-27T09:02:00.000Z"));
    expect(pruned).toBe(1);
    const activeAfterPrune = await consume("k:new", 3, 60, {
      store,
      now: new Date("2026-11-27T09:05:20.000Z"),
    });
    expect(activeAfterPrune.remaining).toBe(1);
  });

  it("validates key and limit inputs", async () => {
    const store = createMemoryRateLimitStore();
    await expect(consume("", 5, 60, { store })).rejects.toThrow(RangeError);
    await expect(consume("x".repeat(257), 5, 60, { store })).rejects.toThrow(RangeError);
    await expect(consume("k", 0, 60, { store })).rejects.toThrow(RangeError);
    await expect(consume("k", 5, 0, { store })).rejects.toThrow(RangeError);
  });
});
