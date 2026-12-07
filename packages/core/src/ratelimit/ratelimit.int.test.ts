import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { testDb, withRollback } from "@campus-msot/db/test-harness";

import { consume, hashRateLimitKey, pruneExpiredRateLimits } from "./index";

describe("rate_limit_bucket (PostgreSQL)", () => {
  it("shares fixed-window state across separate callers against the same DB", () =>
    withRollback(async (db) => {
      const key = hashRateLimitKey("login-email", "multi-instance@students.mirai.test");
      const t0 = new Date("2026-11-27T10:02:00.000Z");

      // Simulate instance A consuming 3 slots and instance B consuming 2 more.
      for (let i = 0; i < 3; i++) {
        const res = await consume(key, 5, 900, { db, now: t0 });
        expect(res.allowed).toBe(true);
      }
      for (let i = 0; i < 2; i++) {
        const res = await consume(key, 5, 900, { db, now: t0 });
        expect(res.allowed).toBe(true);
      }

      // 6th hit in the same 15-minute window is denied.
      const sixth = await consume(key, 5, 900, {
        db,
        now: new Date("2026-11-27T10:14:30.000Z"),
      });
      expect(sixth.allowed).toBe(false);
      expect(sixth.remaining).toBe(0);
      expect(sixth.retryAfterSec).toBe(30);

      // The next 15-minute window opens with a fresh counter.
      const nextWindow = await consume(key, 5, 900, {
        db,
        now: new Date("2026-11-27T10:15:00.000Z"),
      });
      expect(nextWindow.allowed).toBe(true);
      expect(nextWindow.remaining).toBe(4);
    }));

  it("enforces exact limit under concurrent bursts across pooled connections", async () => {
    const db = testDb();
    const key = hashRateLimitKey("burst-test", `concurrent-${Date.now()}-${Math.random()}`);
    const now = new Date("2026-11-27T11:00:00.000Z");

    try {
      const results = await Promise.all(
        Array.from({ length: 12 }, () => consume(key, 5, 900, { db, now })),
      );
      const allowedCount = results.filter((r) => r.allowed).length;
      const deniedCount = results.filter((r) => !r.allowed).length;
      expect(allowedCount).toBe(5);
      expect(deniedCount).toBe(7);

      const [row] = await db
        .select()
        .from(schema.rateLimitBucket)
        .where(eq(schema.rateLimitBucket.key, key));
      expect(row?.count).toBe(5);
    } finally {
      await db.delete(schema.rateLimitBucket).where(eq(schema.rateLimitBucket.key, key));
    }
  });

  it("prunes only expired buckets", () =>
    withRollback(async (db) => {
      const oldKey = hashRateLimitKey("prune", "old");
      const liveKey = hashRateLimitKey("prune", "live");
      await consume(oldKey, 3, 60, { db, now: new Date("2026-11-27T08:00:00.000Z") });
      await consume(liveKey, 3, 60, { db, now: new Date("2026-11-27T08:05:00.000Z") });

      const removed = await pruneExpiredRateLimits(db, new Date("2026-11-27T08:02:00.000Z"));
      expect(removed).toBeGreaterThanOrEqual(1);

      const oldRows = await db
        .select()
        .from(schema.rateLimitBucket)
        .where(eq(schema.rateLimitBucket.key, oldKey));
      const liveRows = await db
        .select()
        .from(schema.rateLimitBucket)
        .where(eq(schema.rateLimitBucket.key, liveKey));
      expect(oldRows).toEqual([]);
      expect(liveRows).toHaveLength(1);
    }));
});
