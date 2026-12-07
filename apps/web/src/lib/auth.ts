import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  FRESH_AUTH_DEFAULT_MIN,
  getActiveGrantsForUser,
  getActiveSession,
  getAuth,
  isFreshAuth,
  isMfaSatisfied,
  requireFreshAuth,
  requireMfaSatisfied,
  SESSION_COOKIE_NAMES,
  TWO_FACTOR_COOKIE_NAMES,
  type ActiveGrant,
  type ActiveSession,
} from "@campus-msot/core/auth";
import { sanitizeNextPath } from "@campus-msot/core/url";

export { requireFreshAuth, requireMfaSatisfied };

export interface SessionWithMfa {
  session: ActiveSession;
  grants: ActiveGrant[];
  mfaSatisfied: boolean;
}

/**
 * Resolve the active session for the current Next.js request. Avoids touching the auth instance or
 * database when no session cookie is present.
 */
export async function getCurrentSession(): Promise<ActiveSession | null> {
  const cookieStore = await cookies();
  const hasSessionCookie = SESSION_COOKIE_NAMES.some((name) => cookieStore.has(name));
  if (!hasSessionCookie) return null;
  return getActiveSession(getAuth(), await headers());
}

/** Resolve the active session together with active role grants and Super Admin MFA satisfaction. */
export async function getCurrentSessionWithMfa(): Promise<SessionWithMfa | null> {
  const session = await getCurrentSession();
  if (!session) return null;
  const grants = await getActiveGrantsForUser(undefined, session.user.id);
  const mfaSatisfied = isMfaSatisfied({
    twoFactorEnabled: session.user.twoFactorEnabled === true,
    grants,
  });
  return { session, grants, mfaSatisfied };
}

/** Return true if Better Auth's pending two-factor login challenge cookie is present. */
export async function hasTwoFactorChallengeCookie(): Promise<boolean> {
  const cookieStore = await cookies();
  return TWO_FACTOR_COOKIE_NAMES.some((name) => cookieStore.has(name));
}

/**
 * Enforce the Super Admin MFA lock on non-MFA routes: a signed-in Super Admin without TOTP
 * cannot remain on non-MFA pages and is redirected to `/mfa/setup`.
 */
export async function enforceSuperAdminMfaSetup(): Promise<SessionWithMfa | null> {
  const ctx = await getCurrentSessionWithMfa();
  if (ctx && !ctx.mfaSatisfied) {
    redirect("/mfa/setup");
  }
  return ctx;
}

/**
 * Require a signed-in, MFA-satisfied session whose authentication or re-authentication timestamp
 * is strictly within `maxAgeMin` minutes (defaults to 15), redirecting to `/reauth?next=` otherwise.
 */
export async function requireFreshSession(
  maxAgeMin: number = FRESH_AUTH_DEFAULT_MIN,
  nextPath = "/",
): Promise<SessionWithMfa> {
  const safeNext = sanitizeNextPath(nextPath);
  const ctx = await getCurrentSessionWithMfa();
  if (!ctx) {
    redirect(`/login?next=${encodeURIComponent(safeNext)}`);
  }
  if (!ctx.mfaSatisfied) {
    redirect("/mfa/setup");
  }
  if (!isFreshAuth(ctx.session.session, maxAgeMin)) {
    redirect(`/reauth?next=${encodeURIComponent(safeNext)}`);
  }
  return ctx;
}
