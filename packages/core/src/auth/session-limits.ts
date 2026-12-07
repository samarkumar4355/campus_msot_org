import { SESSION_POLICY } from "./policy";

/** The parts of a session the admin limits look at. */
export interface SessionTimes {
  /** Sign-in time. */
  createdAt: Date;
  /** Last authenticated activity; `null` means none recorded since sign-in. */
  lastActiveAt: Date | null;
}

/** The parts of a `role_assignment` row the admin limits look at. */
export interface GrantState {
  role: "campus_admin" | "super_admin" | "content_editor";
  revokedAt: Date | null;
}

export type AdminSessionCheck =
  { ok: true; limited: boolean } | { ok: false; reason: "absolute_timeout" | "idle_timeout" };

/**
 * Admin session limits (plan.md §10.1 item 2): a user holding ANY active staff grant
 * (campus_admin, super_admin or content_editor) has sessions capped at 12 h from sign-in and 2 h
 * of inactivity. Students without a grant keep the 7-day rolling session.
 *
 * Pure: the caller (Phase 5 `getViewer`) loads the grants, passes the session, and revokes the
 * session when the result is not ok. A session is expired once the elapsed time REACHES the limit.
 */
export function enforceAdminSessionLimits(
  session: SessionTimes,
  grants: readonly GrantState[],
  now: Date = new Date(),
): AdminSessionCheck {
  const limited = grants.some((grant) => grant.revokedAt === null);
  if (!limited) return { ok: true, limited: false };

  const nowMs = now.getTime();
  if (nowMs - session.createdAt.getTime() >= SESSION_POLICY.adminAbsoluteMs) {
    return { ok: false, reason: "absolute_timeout" };
  }
  const lastActive = session.lastActiveAt ?? session.createdAt;
  if (nowMs - lastActive.getTime() >= SESSION_POLICY.adminIdleMs) {
    return { ok: false, reason: "idle_timeout" };
  }
  return { ok: true, limited: true };
}
