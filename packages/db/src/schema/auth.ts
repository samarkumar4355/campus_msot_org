// plan.md §9.4: the tables Better Auth reads and writes (`user`, `session`, `account`,
// `verification`, and the two-factor plugin's `two_factor`).
//
// Shape follows better-auth 1.7.28: core fields from `@better-auth/core` `getAuthTables` and the
// two-factor plugin schema (`better-auth/plugins/two-factor`). The Drizzle adapter addresses each
// table by its export key below ("user", "session", "account", "verification", "twoFactor") and
// each column by its PROPERTY name, so property names must match Better Auth's field names while
// the SQL columns stay snake_case. Extra columns must be nullable or have a default (Better Auth's
// runtime schema check rejects a required column it never writes). packages/core/auth validates the
// schema at startup (`advanced.database.validateSchema`, default on).
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

import { citext, idColumn, timestamps, timestamptz } from "./columns";
import { userStatus } from "./enums";

export const user = pgTable(
  "user",
  {
    id: idColumn(),
    name: text("name").notNull(),
    email: citext("email").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    /** Better Auth `user.additionalFields.status` (input: false). Disabled users get no session. */
    status: userStatus("status").notNull().default("active"),
    /** Written by the two-factor plugin once TOTP is verified. */
    twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
    lastLoginAt: timestamptz("last_login_at"),
    lastActivityAt: timestamptz("last_activity_at"),
    ...timestamps(),
  },
  (t) => [
    unique("user_email_key").on(t.email),
    check("user_name_length_check", sql`char_length(${t.name}) BETWEEN 1 AND 200`),
    check(
      "user_email_format_check",
      sql`(${t.email})::text ~ '^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$'`,
    ),
  ],
);

/**
 * Database sessions store only a prefixed SHA-256 token digest. The auth adapter hashes incoming
 * random tokens; the browser retains the original HMAC-signed token. Digests cannot authenticate.
 */
export const session = pgTable(
  "session",
  {
    id: idColumn(),
    expiresAt: timestamptz("expires_at").notNull(),
    token: text("token").notNull(),
    /** HMAC of the client IP (packages/core/auth), never the raw address (plan.md §9.4). */
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /**
     * Last authenticated activity. Better Auth `session.additionalFields.lastActiveAt`; refreshed by
     * the request path (Phase 5 `getViewer`) and used for the admin idle limit (2 h).
     */
    lastActiveAt: timestamptz("last_active_at").notNull().defaultNow(),
    /** Last password/TOTP re-authentication time for sensitive actions (plan.md §10.1 item 3). */
    reauthAt: timestamptz("reauth_at"),
    ...timestamps(),
  },
  (t) => [
    unique("session_token_key").on(t.token),
    index("session_user_id_idx").on(t.userId),
    index("session_expires_at_idx").on(t.expiresAt),
  ],
);

/** Credentials and (later) linked providers. Email/password rows: providerId "credential". */
export const account = pgTable(
  "account",
  {
    id: idColumn(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamptz("access_token_expires_at"),
    refreshTokenExpiresAt: timestamptz("refresh_token_expires_at"),
    scope: text("scope"),
    /** Password hash (scrypt, Better Auth default). Never returned by Better Auth APIs. */
    password: text("password"),
    ...timestamps(),
  },
  (t) => [
    unique("account_provider_account_key").on(t.providerId, t.accountId),
    index("account_user_id_idx").on(t.userId),
  ],
);

/**
 * Short-lived Better Auth verification values (e.g. password-reset tokens). Identifiers are stored
 * hashed (`verification.storeIdentifier: "hashed"` in packages/core/auth).
 */
export const verification = pgTable(
  "verification",
  {
    id: idColumn(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
    ...timestamps(),
  },
  (t) => [
    index("verification_identifier_idx").on(t.identifier),
    index("verification_expires_at_idx").on(t.expiresAt),
  ],
);

/**
 * Two-factor plugin table (TOTP secret and backup codes, both encrypted by Better Auth with
 * BETTER_AUTH_SECRET). The plugin keeps one row per user (find, then update or create), so
 * `user_id` is unique.
 */
export const twoFactor = pgTable(
  "two_factor",
  {
    id: idColumn(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").notNull().default(true),
    failedVerificationCount: integer("failed_verification_count").notNull().default(0),
    lockedUntil: timestamptz("locked_until"),
    ...timestamps(),
  },
  (t) => [
    unique("two_factor_user_id_key").on(t.userId),
    check("two_factor_failed_verification_count_check", sql`${t.failedVerificationCount} >= 0`),
  ],
);
