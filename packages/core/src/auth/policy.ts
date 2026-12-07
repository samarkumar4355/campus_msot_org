// Authentication policy constants (plan.md §10.1). One place, so tests, docs and later phases agree.

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_S = 24 * 60 * 60;

export const SESSION_POLICY = {
  /** Every session: 7-day rolling expiry (seconds, Better Auth `session.expiresIn`). */
  expiresInSec: 7 * DAY_S,
  /** Extend the expiry at most once a day when the session is used (`session.updateAge`). */
  updateAgeSec: DAY_S,
  /** Sessions of users holding an active admin grant: hard cap from sign-in (plan.md §10.1). */
  adminAbsoluteMs: 12 * HOUR_MS,
  /** …and maximum inactivity. */
  adminIdleMs: 2 * HOUR_MS,
} as const;

export const PASSWORD_POLICY = {
  /** plan.md §10.1 item 1. */
  minLength: 10,
  /** Better Auth default; bounds scrypt work per request. */
  maxLength: 128,
} as const;

export const PASSWORD_RESET_POLICY = {
  /** plan.md §10.1 item 7: single-use token valid for 30 minutes. */
  expiresInSec: 30 * 60,
  expiresInMinutes: 30,
} as const;

export const SET_PASSWORD_POLICY = {
  /** Prompt 4.4 item 2: single-use set-password link valid for 30 minutes. */
  expiresInMs: 30 * 60_000,
  expiresInMinutes: 30,
} as const;

export const ACTIVATION_POLICY = {
  /** plan.md §6.2: single-use student activation link valid for 30 minutes. */
  expiresInMs: 30 * 60_000,
  expiresInMinutes: 30,
  /** plan.md §10.1 item 8 & Prompt 6.3: 5 failed roll-number attempts burns the token. */
  maxRollNoAttempts: 5,
  /** Enumeration-safe response returned for all activation request eligibility paths. */
  genericRequestMessage: "If you're eligible, we've emailed a link",
} as const;

export const STAFF_INVITE_POLICY = {
  /** Prompt 7.3: single-use staff invitation link valid for 7 days. */
  expiresInMs: 7 * 24 * 60 * 60_000,
  expiresInDays: 7,
} as const;

export const FRESH_AUTH_DEFAULT_MIN = 15;

export const AUTH_RATE_LIMITS = {
  /** plan.md §10.1 item 8: login 5 per 15 min per email, 30 per 15 min per IP. */
  loginPerEmail: { limit: 5, windowSec: 15 * 60 },
  loginPerIp: { limit: 30, windowSec: 15 * 60 },
  /** plan.md §10.1 item 8: activation 5 per hour per email, 20 per hour per IP. */
  activationPerEmail: { limit: 5, windowSec: 60 * 60 },
  activationPerIp: { limit: 20, windowSec: 60 * 60 },
  /** plan.md §10.1 item 8: reset 3 per hour per email. */
  resetPerEmail: { limit: 3, windowSec: 60 * 60 },
  /** Re-authentication attempts per user within 15 minutes. */
  reauthPerUser: { limit: 10, windowSec: 15 * 60 },
} as const;

export const SESSION_COOKIE_NAMES = ["msot.session_token", "__Secure-msot.session_token"] as const;

export const TWO_FACTOR_COOKIE_NAMES = ["msot.two_factor", "__Secure-msot.two_factor"] as const;

/** Display name; also the default TOTP issuer shown in authenticator apps. */
export const AUTH_APP_NAME = "Campus MSOT";

/**
 * Better Auth endpoints this product never uses. Disabled so they are not attack surface
 * (each returns 404). Paths verified against better-auth 1.7.28 (`createAuthEndpoint` names).
 * A later phase that needs one removes it here in the same change (e.g. Phase 12 GitHub linking
 * may need `/link-social`).
 */
export const DISABLED_AUTH_PATHS = [
  // Profile and account changes go through our own audited server actions (Phases 6 and 10).
  "/update-user",
  "/change-email",
  "/delete-user",
  "/delete-user/callback",
  // No social or OAuth sign-in (SSO is conditional, OQ-02c).
  "/sign-in/social",
  "/callback/:id",
  "/link-social",
  "/unlink-account",
  "/get-access-token",
  "/refresh-token",
  "/account-info",
  // Emails are verified by roster activation (Phase 6), not by Better Auth's verification mail.
  "/send-verification-email",
  "/verify-email",
  // Session fields are server-managed.
  "/update-session",
  // Sessions and passwords are managed by audited Server Actions on /app/me/settings (Phase 6.4),
  // which call these through the server-side `auth.api` (disabledPaths only blocks HTTP).
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/change-password",
  // Second factor is TOTP only (plan.md §10.1 item 4); no email/SMS one-time codes.
  "/two-factor/send-otp",
  "/two-factor/verify-otp",
] as const;
