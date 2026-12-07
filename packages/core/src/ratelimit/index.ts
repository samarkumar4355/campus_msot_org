// DB-backed fixed-window rate limiter (plan.md §10.1 item 8). Safe across multiple app
// instances via atomic PostgreSQL ON CONFLICT DO UPDATE; also accepts an in-memory store for tests.
import { createHash, createHmac } from "node:crypto";

import { lt, sql } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

export const MAX_RATE_LIMIT_KEY_LENGTH = 256;

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterSec: number;
}

export interface RateLimitIncrementInput {
  key: string;
  limit: number;
  windowStart: Date;
  expiresAt: Date;
}

export interface RateLimitStore {
  /** Atomically admit up to `limit` hits for `(key, windowStart)`. Returns count or `null` if capped. */
  increment(input: RateLimitIncrementInput): Promise<number | null>;
  pruneExpired?(before: Date): Promise<number>;
}

export interface ConsumeOptions {
  db?: Executor;
  store?: RateLimitStore;
  now?: Date;
}

export interface WindowBounds {
  windowStart: Date;
  expiresAt: Date;
}

/** Compute aligned UTC fixed-window bounds `[windowStart, expiresAt)` for `now`. */
export function fixedWindowBounds(now: Date, windowSec: number): WindowBounds {
  if (!Number.isInteger(windowSec) || windowSec < 1) {
    throw new RangeError("windowSec must be a positive integer");
  }
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) {
    throw new RangeError("now must be a valid Date");
  }
  const windowMs = windowSec * 1000;
  const startMs = Math.floor(nowMs / windowMs) * windowMs;
  return {
    windowStart: new Date(startMs),
    expiresAt: new Date(startMs + windowMs),
  };
}

/**
 * Deterministic hashed bucket key so raw emails or IP addresses are never stored in `rate_limit_bucket`.
 * Pass `secret` for keyed HMAC-SHA256 when available.
 */
export function hashRateLimitKey(namespace: string, identifier: string, secret?: string): string {
  const ns = namespace.trim();
  if (!ns || /[:\s]/.test(ns)) {
    throw new RangeError("namespace must be a non-empty token without colons or whitespace");
  }
  const payload = `${ns}:${identifier}`;
  const digest = secret
    ? createHmac("sha256", secret).update(payload).digest("hex")
    : createHash("sha256").update(payload).digest("hex");
  return `${ns}:${digest.slice(0, 48)}`;
}

/** PostgreSQL-backed store using atomic single-statement ON CONFLICT upsert. */
export function createPostgresRateLimitStore(db: Executor): RateLimitStore {
  return {
    async increment({ key, limit, windowStart, expiresAt }) {
      const rows = await db
        .insert(schema.rateLimitBucket)
        .values({ key, windowStart, count: 1, expiresAt })
        .onConflictDoUpdate({
          target: [schema.rateLimitBucket.key, schema.rateLimitBucket.windowStart],
          set: { count: sql`${schema.rateLimitBucket.count} + 1` },
          setWhere: sql`${schema.rateLimitBucket.count} < ${limit}`,
        })
        .returning({ count: schema.rateLimitBucket.count });
      return rows[0]?.count ?? null;
    },
    async pruneExpired(before: Date) {
      const removed = await db
        .delete(schema.rateLimitBucket)
        .where(lt(schema.rateLimitBucket.expiresAt, before))
        .returning({ key: schema.rateLimitBucket.key });
      return removed.length;
    },
  };
}

/** In-memory fixed-window store for unit tests (same contract as the Postgres store). */
export function createMemoryRateLimitStore(): RateLimitStore {
  const buckets = new Map<string, { count: number; expiresAt: number }>();
  return {
    increment({ key, limit, windowStart, expiresAt }) {
      const composite = `${key}\0${windowStart.getTime()}`;
      const existing = buckets.get(composite);
      if (!existing) {
        buckets.set(composite, { count: 1, expiresAt: expiresAt.getTime() });
        return Promise.resolve(1);
      }
      if (existing.count >= limit) return Promise.resolve(null);
      existing.count += 1;
      return Promise.resolve(existing.count);
    },
    pruneExpired(before: Date) {
      const cutoff = before.getTime();
      let removed = 0;
      for (const [composite, entry] of buckets) {
        if (entry.expiresAt < cutoff) {
          buckets.delete(composite);
          removed += 1;
        }
      }
      return Promise.resolve(removed);
    },
  };
}

/** Delete expired rate-limit buckets from PostgreSQL (safe to run periodically). */
export async function pruneExpiredRateLimits(
  db: Executor,
  before: Date = new Date(),
): Promise<number> {
  const store = createPostgresRateLimitStore(db);
  return (await store.pruneExpired?.(before)) ?? 0;
}

/**
 * Consume one slot from the fixed-window bucket `(key, limit, windowSec)`.
 * Defaults to the runtime PostgreSQL database (`getDb()`).
 */
export async function consume(
  key: string,
  limit: number,
  windowSec: number,
  options: ConsumeOptions = {},
): Promise<RateLimitResult> {
  if (typeof key !== "string" || key.trim() === "" || key.length > MAX_RATE_LIMIT_KEY_LENGTH) {
    throw new RangeError(`key must be between 1 and ${MAX_RATE_LIMIT_KEY_LENGTH} characters`);
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("limit must be a positive integer");
  }
  const now = options.now ?? new Date();
  const { windowStart, expiresAt } = fixedWindowBounds(now, windowSec);
  const store = options.store ?? createPostgresRateLimitStore(options.db ?? getDb());
  const count = await store.increment({ key, limit, windowStart, expiresAt });

  if (count === null) {
    const retryAfterSec = Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000));
    return { allowed: false, limit, remaining: 0, resetAt: expiresAt, retryAfterSec };
  }

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - count),
    resetAt: expiresAt,
    retryAfterSec: 0,
  };
}
