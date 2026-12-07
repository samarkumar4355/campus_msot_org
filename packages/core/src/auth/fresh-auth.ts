import { eq } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { getDb, schema, type Executor } from "@campus-msot/db";

import { consume, hashRateLimitKey, type RateLimitResult } from "../ratelimit";
import { AUTH_RATE_LIMITS, FRESH_AUTH_DEFAULT_MIN } from "./policy";

export class FreshAuthRequiredError extends Error {
  override name = "FreshAuthRequiredError";
  constructor(
    readonly maxAgeMin: number,
    message = `Re-authentication within ${maxAgeMin} minutes is required for this action.`,
  ) {
    super(message);
  }
}

export interface FreshAuthTimes {
  createdAt: Date;
  reauthAt?: Date | null;
}

/**
 * Returns true if the session was established or re-authenticated strictly within `maxAgeMin`
 * minutes (plan.md §10.1 item 3). Expires once elapsed time reaches `maxAgeMin` minutes.
 */
export function isFreshAuth(
  session: FreshAuthTimes | null | undefined,
  maxAgeMin: number = FRESH_AUTH_DEFAULT_MIN,
  now: Date = new Date(),
): boolean {
  if (!Number.isFinite(maxAgeMin) || maxAgeMin <= 0) {
    throw new RangeError("maxAgeMin must be a positive finite number");
  }
  if (!session) return false;
  const createdMs = session.createdAt.getTime();
  const reauthMs = session.reauthAt ? session.reauthAt.getTime() : 0;
  const authMs = Math.max(createdMs, reauthMs);
  if (!Number.isFinite(authMs)) return false;
  const elapsedMs = now.getTime() - authMs;
  return elapsedMs < maxAgeMin * 60_000;
}

/**
 * Enforce recent authentication (plan.md §10.1 item 3). Throws {@link FreshAuthRequiredError}
 * when the session is absent or older than `maxAgeMin` minutes since sign-in / last re-auth.
 */
export function requireFreshAuth(
  session: FreshAuthTimes | null | undefined,
  maxAgeMin: number = FRESH_AUTH_DEFAULT_MIN,
  now: Date = new Date(),
): asserts session is FreshAuthTimes {
  if (!isFreshAuth(session, maxAgeMin, now)) {
    throw new FreshAuthRequiredError(maxAgeMin);
  }
}

/** Record a password or TOTP re-authentication timestamp without altering `session.createdAt`. */
export async function recordSessionReauth(
  db: Executor = getDb(),
  sessionId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const updated = await db
    .update(schema.session)
    .set({ reauthAt: now })
    .where(eq(schema.session.id, sessionId))
    .returning({ id: schema.session.id });
  return updated.length > 0;
}

/** Rate-limit re-authentication attempts per user (10 per 15 minutes). */
export async function consumeReauthAttempt(
  userId: string,
  db: Executor = getDb(),
  secret: string = loadServerEnv().BETTER_AUTH_SECRET ?? "",
): Promise<RateLimitResult> {
  return consume(
    hashRateLimitKey("reauth-user", userId, secret || undefined),
    AUTH_RATE_LIMITS.reauthPerUser.limit,
    AUTH_RATE_LIMITS.reauthPerUser.windowSec,
    { db },
  );
}
