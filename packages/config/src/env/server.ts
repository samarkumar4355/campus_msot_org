import { z } from "zod";

import { formatEnvError, type EnvSource, EnvValidationError } from "./errors";

/** Treat empty strings (e.g. `FOO=` in a .env file) as "not set". */
const optionalString = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const portNumber = z
  .string()
  .regex(/^\d+$/, "must be a TCP port number (1–65535)")
  .transform((value) => Number(value))
  .pipe(z.number().int().min(1).max(65535));

const postgresUrl = z
  .string()
  .refine(
    (value) => /^postgres(ql)?:\/\//.test(value),
    "must be a postgres:// or postgresql:// URL",
  );

const booleanFlag = z
  .enum(["true", "false", "1", "0"], { error: 'must be "true" or "false"' })
  .transform((value) => value === "true" || value === "1");

const ianaTimeZone = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, "must be a valid IANA time zone (e.g. Asia/Kolkata)");

export const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

/**
 * Variables that may be omitted in `development` and `test` but are REQUIRED in `production`.
 * Later phases tighten this list as features start to depend on them.
 */
export const REQUIRED_IN_PRODUCTION = [
  "APP_BASE_URL",
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "MAIL_FROM",
  "GITHUB_OAUTH_CLIENT_ID",
  "GITHUB_OAUTH_CLIENT_SECRET",
  "SENTRY_DSN",
  "SENTRY_RELEASE",
] as const;

const nonempty = z.string().trim().min(1);
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const sentryDsn = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || (url.protocol === "http:" && localHosts.has(url.hostname))) &&
      Boolean(url.username) &&
      !url.password &&
      /^\/\d+$/.test(url.pathname) &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}, "must be a Sentry DSN using HTTPS (HTTP is local-only)");

/** Minimum length of BETTER_AUTH_SECRET (e.g. `openssl rand -base64 32` gives 44 characters). */
export const AUTH_SECRET_MIN_LENGTH = 32;

/** Server-only configuration. Never import the parsed result into client components. */
export const serverEnvSchema = z
  .object({
    NODE_ENV: optionalString(z.enum(["development", "test", "production"])).default("development"),
    /** Public base URL of the web app. Optional in dev/test (defaults to http://localhost:3000). */
    APP_BASE_URL: optionalString(z.url({ protocol: /^https?$/ })),
    /**
     * Runtime DB connection as the least-privilege `campus_app` role. Required in production; in
     * dev/test it is checked when a DB connection is first opened (`@campus-msot/db`), so commands
     * that never touch the DB (lint, build, unit tests) work without it.
     */
    DATABASE_URL: optionalString(postgresUrl),
    /** Migration-only DB connection as the `campus_owner` role. Never used by the running app. */
    DATABASE_URL_MIGRATOR: optionalString(postgresUrl),
    /** Integration-test database as `campus_app` (must be a disposable `_test` database). */
    TEST_DATABASE_URL: optionalString(postgresUrl),
    /** Owner (`campus_owner`) connection to the same test database; used to migrate it. */
    TEST_DATABASE_URL_MIGRATOR: optionalString(postgresUrl),
    /**
     * Comma-separated Supabase project refs (the 20-character id in the project URL) of the DEV and
     * TEST projects. `pnpm db:reset:local`, the test harness and e2e fixtures refuse any remote
     * database outside this list. Never list a production project; refused in production.
     */
    DB_RESET_ALLOWED_PROJECTS: optionalString(
      z
        .string()
        .regex(
          /^[a-z0-9]{20}(,[a-z0-9]{20})*$/,
          "must be comma-separated 20-character project refs",
        ),
    ),
    /** Supabase project URL (https://<ref>.supabase.co). Used only for Supabase Storage. */
    SUPABASE_URL: optionalString(z.url({ protocol: /^https$/ })),
    /**
     * Supabase service-role key. Server-only: it bypasses Storage policies, so it must never reach
     * browser code or a NEXT_PUBLIC_ variable.
     */
    SUPABASE_SERVICE_ROLE_KEY: optionalString(nonempty),
    LOG_LEVEL: optionalString(z.enum(LOG_LEVELS)).default("info"),
    /** Enables development-only routes such as the component gallery. Refused in production. */
    ENABLE_DEV_ROUTES: optionalString(booleanFlag).default(false),
    /** Enable only behind an ingress that strips client-supplied forwarding headers. */
    AUTH_TRUST_PROXY_HEADERS: optionalString(booleanFlag),
    /** Time zone for scheduled jobs. */
    CRON_TIMEZONE: optionalString(ianaTimeZone).default("Asia/Kolkata"),
    /**
     * Better Auth signing/encryption secret. Required in production; in dev/test it is checked when
     * the auth instance is first built (`@campus-msot/core/auth`), so commands that never touch auth
     * work without it. Better Auth's own built-in fallback secret is never used.
     */
    BETTER_AUTH_SECRET: optionalString(
      z.string().min(AUTH_SECRET_MIN_LENGTH, {
        error: `must be at least ${AUTH_SECRET_MIN_LENGTH} characters (openssl rand -base64 32)`,
      }),
    ),
    /**
     * Better Auth reads these two itself and would send usage telemetry to an external endpoint
     * (G15: no project data to third parties). Accepted only when unset or false.
     */
    BETTER_AUTH_TELEMETRY: optionalString(
      z.enum(["false", "0"], { error: "must be unset or false (telemetry is not allowed)" }),
    ),
    BETTER_AUTH_TELEMETRY_ENDPOINT: optionalString(
      z.never({ error: "must not be set (telemetry is not allowed)" }),
    ),
    /** SMTP transport configuration (native Mailpit locally; production provider in Phase 25). */
    SMTP_HOST: optionalString(z.string().trim().min(1)),
    SMTP_PORT: optionalString(portNumber),
    SMTP_USER: optionalString(z.string().min(1)),
    SMTP_PASSWORD: optionalString(z.string().min(1)),
    MAIL_FROM: optionalString(z.string().trim().min(1)),
    GITHUB_OAUTH_CLIENT_ID: optionalString(nonempty),
    GITHUB_OAUTH_CLIENT_SECRET: optionalString(nonempty),
    GITHUB_SYNC_TOKEN: optionalString(nonempty),
    GITHUB_APP_ID: optionalString(z.string().regex(/^[1-9]\d*$/)),
    GITHUB_APP_PRIVATE_KEY: optionalString(nonempty),
    GITHUB_APP_INSTALLATION_ID: optionalString(z.string().regex(/^[1-9]\d*$/)),
    SENTRY_DSN: optionalString(sentryDsn),
    SENTRY_RELEASE: optionalString(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._@+-]{0,199}$/)),
    SENTRY_ENVIRONMENT: optionalString(z.enum(["development", "test", "staging", "production"])),
    WORKER_HEALTH_PORT: optionalString(portNumber).default(3001),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== "production") return;
    for (const name of REQUIRED_IN_PRODUCTION) {
      if (env[name] === undefined) {
        ctx.addIssue({ code: "custom", path: [name], message: "required in production" });
      }
    }
    if (!env.GITHUB_SYNC_TOKEN) {
      for (const name of [
        "GITHUB_APP_ID",
        "GITHUB_APP_PRIVATE_KEY",
        "GITHUB_APP_INSTALLATION_ID",
      ] as const) {
        if (!env[name])
          ctx.addIssue({
            code: "custom",
            path: [name],
            message: "required without GITHUB_SYNC_TOKEN",
          });
      }
    }
    if (env.APP_BASE_URL && URL.canParse(env.APP_BASE_URL)) {
      const url = new URL(env.APP_BASE_URL);
      if (
        (url.protocol !== "https:" && !localHosts.has(url.hostname)) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== "/"
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["APP_BASE_URL"],
          message: "must be an HTTPS origin (HTTP is local-only)",
        });
      }
    }
    if (env.DB_RESET_ALLOWED_PROJECTS) {
      ctx.addIssue({
        code: "custom",
        path: ["DB_RESET_ALLOWED_PROJECTS"],
        message: "must not be set in production",
      });
    }
    if (env.ENABLE_DEV_ROUTES) {
      ctx.addIssue({
        code: "custom",
        path: ["ENABLE_DEV_ROUTES"],
        message: "must not be enabled in production",
      });
    }
  })
  .transform(
    ({ BETTER_AUTH_TELEMETRY: _telemetry, BETTER_AUTH_TELEMETRY_ENDPOINT: _endpoint, ...env }) => ({
      ...env,
      APP_BASE_URL: env.APP_BASE_URL ?? "http://localhost:3000",
    }),
  );

export type ServerEnv = z.output<typeof serverEnvSchema>;

/**
 * Parse and validate server configuration. Throws {@link EnvValidationError}, whose message lists
 * variable NAMES only (never values), so it is safe to print.
 */
export function loadServerEnv(source: EnvSource = process.env): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) throw formatEnvError("server", result.error, source);
  return result.data;
}

export { EnvValidationError };
