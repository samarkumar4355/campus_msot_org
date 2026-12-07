// Server-side session revocation. Sessions live only in the database (no secondary storage, no
// cookie cache), so deleting the row ends the session on its very next request.
import { and, desc, eq, gt, ne, sql } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import type { Auth } from "./instance";

export type AuthSessionResult = Awaited<ReturnType<Auth["api"]["getSession"]>>;
export type ActiveSession = NonNullable<AuthSessionResult>;

/**
 * Resolve the active database session for request headers, rejecting disabled users.
 * Returns `null` when unauthenticated, expired, revoked, or disabled.
 */
export async function getActiveSession(
  auth: Auth,
  headers: Headers,
): Promise<ActiveSession | null> {
  const result = await auth.api.getSession({ headers });
  if (!result) return null;
  if (result.user.status !== "active") return null;
  return result;
}

/** Revoke one session by id. Returns whether a session was removed. */
export async function revokeSession(db: Executor, sessionId: string): Promise<boolean> {
  const removed = await db
    .delete(schema.session)
    .where(eq(schema.session.id, sessionId))
    .returning({ id: schema.session.id });
  return removed.length > 0;
}

/**
 * Revoke every session of a user ("sign out everywhere", password reset, deactivation). Pass
 * `exceptSessionId` to keep the caller's current session. Returns the number removed.
 */
export async function revokeAllSessionsForUser(
  db: Executor,
  userId: string,
  options: { exceptSessionId?: string } = {},
): Promise<number> {
  const condition = options.exceptSessionId
    ? and(eq(schema.session.userId, userId), ne(schema.session.id, options.exceptSessionId))
    : eq(schema.session.userId, userId);
  const removed = await db
    .delete(schema.session)
    .where(condition)
    .returning({ id: schema.session.id });
  return removed.length;
}

/**
 * Record authenticated activity for the admin idle limit. Throttled: writes only when the stored
 * value is older than `minIntervalMs` (default 60 s), so a busy page does not write per request.
 */
export async function touchSessionActivity(
  db: Executor,
  session: { id: string; lastActiveAt: Date | null },
  now: Date = new Date(),
  minIntervalMs = 60_000,
): Promise<boolean> {
  if (session.lastActiveAt && now.getTime() - session.lastActiveAt.getTime() < minIntervalMs) {
    return false;
  }
  const updated = await db
    .update(schema.session)
    .set({ lastActiveAt: now })
    .where(eq(schema.session.id, session.id))
    .returning({ id: schema.session.id });
  return updated.length > 0;
}

export interface OwnSessionSummary {
  readonly id: string;
  readonly createdAt: Date;
  readonly lastActiveAt: Date | null;
  readonly expiresAt: Date;
  readonly userAgent: string | null;
}

/**
 * List a user's unexpired sessions, most recently active first (Prompt 6.4). `userId` always comes
 * from the server-side viewer, never from client input. Tokens and IP hashes are never returned.
 */
export async function listOwnSessions(
  db: Executor = getDb(),
  userId: string,
  now: Date = new Date(),
): Promise<OwnSessionSummary[]> {
  return db
    .select({
      id: schema.session.id,
      createdAt: schema.session.createdAt,
      lastActiveAt: schema.session.lastActiveAt,
      expiresAt: schema.session.expiresAt,
      userAgent: schema.session.userAgent,
    })
    .from(schema.session)
    .where(and(eq(schema.session.userId, userId), gt(schema.session.expiresAt, now)))
    .orderBy(sql`${schema.session.lastActiveAt} DESC NULLS LAST`, desc(schema.session.createdAt));
}

/**
 * Revoke one of the user's own sessions. Returns false when the id does not exist or belongs to
 * another user, so callers answer both cases with the same 404 (no cross-user probing).
 */
export async function revokeOwnSession(
  db: Executor,
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const removed = await db
    .delete(schema.session)
    .where(and(eq(schema.session.id, sessionId), eq(schema.session.userId, userId)))
    .returning({ id: schema.session.id });
  return removed.length > 0;
}
