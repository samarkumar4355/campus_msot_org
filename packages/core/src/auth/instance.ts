// The Better Auth server instance (plan.md §10.1, ADR-0003). Built against better-auth 1.7.28; every
// option name below was checked in that version's types (`@better-auth/core` BetterAuthOptions,
// `better-auth/plugins/two-factor`, `better-auth/adapters/drizzle`, `better-auth/next-js`).
import { createHmac } from "node:crypto";
import { isIP } from "node:net";

import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins/two-factor";
import { eq } from "drizzle-orm";

import { AUTH_SECRET_MIN_LENGTH, loadServerEnv } from "@campus-msot/config/env";
import { getDb, newId, schema, type Executor } from "@campus-msot/db";

import { writeAudit } from "../audit";
import { createLogger, redact, type Logger } from "../log";
import {
  getMailer,
  sendPasswordResetEmail,
  sendPasswordResetNotificationEmail,
  type Mailer,
} from "../mail";
import { consume, hashRateLimitKey } from "../ratelimit";
import { getActiveGrantsForUser } from "./mfa";
import {
  AUTH_APP_NAME,
  DISABLED_AUTH_PATHS,
  PASSWORD_POLICY,
  PASSWORD_RESET_POLICY,
  SESSION_POLICY,
} from "./policy";
import { loadAuthRateLimits } from "./rate-limit-settings";
import { hashedSessionAdapter } from "./session-adapter";
import { revokeAllSessionsForUser } from "./sessions";

export interface CreateAuthOptions {
  /** Database (or transaction, in tests) Better Auth reads and writes. */
  db: Executor;
  /** BETTER_AUTH_SECRET. Required; Better Auth's built-in fallback secret is never used. */
  secret: string;
  /** Public origin of the web app (APP_BASE_URL). The only trusted origin. */
  baseURL: string;
  /** `production` turns on Secure cookies with the `__Secure-` prefix. */
  nodeEnv: "development" | "test" | "production";
  /**
   * Add Better Auth's `nextCookies()` plugin so `auth.api.*` calls made from Server Actions set
   * cookies through `next/headers`. Only the Next.js app sets this (the plugin imports Next).
   */
  nextJs?: boolean;
  logger?: Logger;
  /** Mailer used for password reset and reset notification emails. Defaults to {@link getMailer}. */
  mailer?: Mailer;
  /**
   * Server-only provisioning instance (Phase 6 roster activation): enables Better Auth's documented
   * `auth.api.signUpEmail` with `autoSignIn: false`. Such an instance is NEVER mounted at
   * `/api/auth` and never exported to the web app; the public handler keeps sign-up disabled.
   */
  serverProvisioning?: boolean;
}

export class AuthConfigError extends Error {
  override name = "AuthConfigError";
}

/** HMAC-SHA256 of the client IP, keyed with the auth secret (plan.md §9.4 stores an IP hash). */
export function hashIpAddress(secret: string, ip: string): string {
  return createHmac("sha256", secret).update(`ip:${ip}`).digest("hex").slice(0, 32);
}

/** Extract a validated IPv4/IPv6 client address from request headers, falling back to `"local"`. */
export function extractClientIp(source?: Headers | Request | null): string {
  const configured = process.env.AUTH_TRUST_PROXY_HEADERS;
  const trusted =
    configured === "true" ||
    configured === "1" ||
    ((configured === undefined || configured === "") && process.env.NODE_ENV !== "production");
  if (!trusted) return "local";
  const headers = source instanceof Request ? source.headers : source;
  if (!headers) return "local";
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp && isIP(realIp) !== 0) return realIp;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first && isIP(first) !== 0) return first;
  }
  return "local";
}

function readAuthErrorStatus(error: unknown): { statusCode?: number; code?: string } {
  if (!error || typeof error !== "object") return {};
  const err = error as { statusCode?: unknown; body?: { code?: unknown } };
  return {
    ...(typeof err.statusCode === "number" ? { statusCode: err.statusCode } : {}),
    ...(typeof err.body?.code === "string" ? { code: err.body.code } : {}),
  };
}

export function isAuthRateLimitError(error: unknown): boolean {
  const info = readAuthErrorStatus(error);
  return info.statusCode === 429 || info.code === "RATE_LIMIT_EXCEEDED";
}

export function isInvalidResetTokenError(error: unknown): boolean {
  const info = readAuthErrorStatus(error);
  return info.code === "INVALID_TOKEN" || info.code === "USER_NOT_FOUND";
}

export function readAuthErrorCode(error: unknown): string | undefined {
  return readAuthErrorStatus(error).code;
}

function normalizedEmailFromBody(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const raw = (body as { email?: unknown }).email;
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

function betterAuthLogger(logger: Logger) {
  return {
    level: "warn" as const,
    log(level: "debug" | "info" | "warn" | "error", message: string, ...args: unknown[]) {
      // Errors keep only name and message; everything else goes through the secret redactor.
      const details = args.map((arg) =>
        arg instanceof Error ? { name: arg.name, message: arg.message } : redact(arg),
      );
      logger[level]({ details }, `better-auth: ${message}`);
    },
  };
}

export function createAuth(options: CreateAuthOptions) {
  const { db, secret, baseURL, nodeEnv } = options;
  if (!secret || secret.length < AUTH_SECRET_MIN_LENGTH) {
    throw new AuthConfigError(
      `BETTER_AUTH_SECRET is missing or shorter than ${AUTH_SECRET_MIN_LENGTH} characters. ` +
        "Generate one with `openssl rand -base64 32` and set it in .env (never commit it).",
    );
  }
  const logger = options.logger ?? createLogger({ name: "auth", level: "info" });
  const production = nodeEnv === "production";
  const normalizedBaseUrl = baseURL.replace(/\/+$/, "");
  const resolveMailer = () => options.mailer ?? getMailer();

  return betterAuth({
    appName: AUTH_APP_NAME,
    baseURL: normalizedBaseUrl,
    basePath: "/api/auth",
    secret,
    database: (authOptions: BetterAuthOptions) =>
      hashedSessionAdapter(
        drizzleAdapter(db, {
          provider: "pg",
          schema: {
            user: schema.user,
            session: schema.session,
            account: schema.account,
            verification: schema.verification,
            twoFactor: schema.twoFactor,
          },
        })(authOptions),
      ),
    // G15: never send usage data to Better Auth's telemetry endpoint (also refused in the env loader).
    telemetry: { enabled: false },
    logger: betterAuthLogger(logger),
    // Replaced by our DB-backed fixed-window rate limiter in `hooks.before` so limits apply
    // consistently across instances and across both HTTP routes and Server Actions.
    rateLimit: { enabled: false },

    emailAndPassword: {
      enabled: true,
      // P4-AC-1: no public sign-up. Accounts come only from roster activation (Phase 6), staff
      // invitations (Phase 7) and the bootstrap CLI. `/sign-up/email` returns 400
      // EMAIL_PASSWORD_SIGN_UP_DISABLED (also for server-side `auth.api.signUpEmail`).
      disableSignUp: !options.serverProvisioning,
      autoSignIn: !options.serverProvisioning,
      minPasswordLength: PASSWORD_POLICY.minLength,
      maxPasswordLength: PASSWORD_POLICY.maxLength,
      // Hashing: Better Auth's default scrypt (plan.md §10.1 item 1; decision recorded in Phase 4).
      resetPasswordTokenExpiresIn: PASSWORD_RESET_POLICY.expiresInSec,
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, token }) {
        if ((user as { status?: unknown }).status === "disabled") return;
        const resetUrl = `${normalizedBaseUrl}/reset-password?token=${encodeURIComponent(token)}`;
        await sendPasswordResetEmail(resolveMailer(), {
          to: user.email,
          recipientName: user.name,
          resetUrl,
          expiresInMinutes: PASSWORD_RESET_POLICY.expiresInMinutes,
        });
      },
      async onPasswordReset({ user }) {
        try {
          await sendPasswordResetNotificationEmail(resolveMailer(), {
            to: user.email,
            recipientName: user.name,
            resetAt: new Date(),
          });
        } catch (error) {
          logger.error(
            {
              event: "auth.password_reset_notification_failed",
              errorName: error instanceof Error ? error.name : "UnknownError",
            },
            "failed to send password reset notification email",
          );
        }
      },
    },

    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-in/email") {
          const email = normalizedEmailFromBody(ctx.body);
          const ip = extractClientIp(ctx.headers ?? ctx.request?.headers);
          // Limits come from the HQ-editable `rateLimits.auth` setting (Prompt 7.4).
          const limits = await loadAuthRateLimits(db);
          const checks = [
            consume(
              hashRateLimitKey("login-ip", ip, secret),
              limits.loginPerIp.limit,
              limits.loginPerIp.windowSec,
              { db },
            ),
          ];
          if (email) {
            checks.push(
              consume(
                hashRateLimitKey("login-email", email, secret),
                limits.loginPerEmail.limit,
                limits.loginPerEmail.windowSec,
                { db },
              ),
            );
          }
          const results = await Promise.all(checks);
          const blocked = results.find((r) => !r.allowed);
          if (blocked) {
            throw new APIError(
              "TOO_MANY_REQUESTS",
              {
                code: "RATE_LIMIT_EXCEEDED",
                message: "Too many requests. Please try again later.",
              },
              { "Retry-After": String(blocked.retryAfterSec) },
            );
          }
        }

        if (ctx.path === "/request-password-reset") {
          const email = normalizedEmailFromBody(ctx.body);
          if (email) {
            const limits = await loadAuthRateLimits(db);
            const result = await consume(
              hashRateLimitKey("reset-email", email, secret),
              limits.resetPerEmail.limit,
              limits.resetPerEmail.windowSec,
              { db },
            );
            if (!result.allowed) {
              throw new APIError(
                "TOO_MANY_REQUESTS",
                {
                  code: "RATE_LIMIT_EXCEEDED",
                  message: "Too many requests. Please try again later.",
                },
                { "Retry-After": String(result.retryAfterSec) },
              );
            }
          }
        }
      }),
    },

    user: {
      additionalFields: {
        status: {
          type: ["active", "disabled"],
          required: false,
          defaultValue: "active",
          input: false,
        },
      },
    },

    session: {
      expiresIn: SESSION_POLICY.expiresInSec,
      updateAge: SESSION_POLICY.updateAgeSec,
      // Database sessions only: no cookie cache, so a revoked session ends on its next request.
      cookieCache: { enabled: false },
      // Better Auth's own freshness check only looks at `createdAt` (default 1 day). Sensitive
      // actions use our stricter `requireFreshAuth(15)`, which also honours `/reauth`.
      freshAge: 0,
      additionalFields: {
        lastActiveAt: {
          type: "date",
          required: false,
          input: false,
          defaultValue: () => new Date(),
        },
        reauthAt: {
          type: "date",
          required: false,
          input: false,
        },
      },
    },

    account: {
      accountLinking: { enabled: false },
    },

    verification: {
      // Password-reset (and other) verification identifiers are stored as hashes, not plaintext.
      storeIdentifier: "hashed",
    },

    advanced: {
      // P4-AC-3: `Secure` and the `__Secure-` prefix in production. HttpOnly, SameSite=Lax and
      // Path=/ are Better Auth's defaults for every auth cookie (asserted in tests).
      useSecureCookies: production,
      cookiePrefix: "msot",
      database: {
        // UUID v7 primary keys, generated in the app like every other table (plan.md §9.1).
        generateId: () => newId(),
      },
    },

    disabledPaths: [...DISABLED_AUTH_PATHS],

    databaseHooks: {
      user: {
        update: {
          async before(data, context) {
            const previous = context?.context.session;
            if (
              context?.path === "/two-factor/verify-totp" &&
              data.twoFactorEnabled === true &&
              previous?.user.twoFactorEnabled === false
            ) {
              // Revoke before publishing enrollment, so older sessions cannot inherit MFA access.
              const userId = previous.user.id;
              const revoked = await revokeAllSessionsForUser(db, userId);
              const grants = await getActiveGrantsForUser(db, userId);
              await writeAudit(
                {
                  actor: {
                    kind: "user",
                    userId,
                    roles: grants.map((grant) =>
                      grant.role === "campus_admin" ? `${grant.role}:${grant.title}` : grant.role,
                    ),
                  },
                  action: "auth.sessions_revoked",
                  entityType: "user",
                  entityId: userId,
                  meta: { reason: "mfa_enrolled", revoked },
                },
                db,
              );
            }
            return { data };
          },
        },
      },
      session: {
        create: {
          async before(session) {
            // A disabled account never gets a session, whatever the sign-in method.
            const [owner] = await db
              .select({ status: schema.user.status })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId))
              .limit(1);
            if (!owner || owner.status !== "active") return false;
            const ip = typeof session.ipAddress === "string" ? session.ipAddress : "";
            return {
              data: {
                ...session,
                ipAddress: ip ? hashIpAddress(secret, ip) : null,
              },
            };
          },
        },
      },
    },

    plugins: [
      twoFactor({ issuer: AUTH_APP_NAME }),
      // Must stay last (Better Auth warns otherwise).
      ...(options.nextJs ? [nextCookies()] : []),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let runtimeAuth: Auth | undefined;

/**
 * The process-wide auth instance on the runtime database, configured from the environment.
 * Created on first use, so builds and commands that never authenticate need no secret.
 */
export function getAuth(): Auth {
  if (!runtimeAuth) {
    const env = loadServerEnv();
    runtimeAuth = createAuth({
      db: getDb(),
      secret: env.BETTER_AUTH_SECRET ?? "",
      baseURL: env.APP_BASE_URL,
      nodeEnv: env.NODE_ENV,
      nextJs: true,
      logger: createLogger({ name: "auth", level: env.LOG_LEVEL }),
      mailer: getMailer(),
    });
  }
  return runtimeAuth;
}
