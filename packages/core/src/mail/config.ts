import { loadServerEnv, type ServerEnv } from "@campus-msot/config/env";

export class MailConfigError extends Error {
  override name = "MailConfigError";
}

export interface MailTransportConfig {
  host: string;
  port: number;
  secure: boolean;
  auth?: { user: string; pass: string };
  from: string;
}

const DEFAULT_DEV_HOST = "localhost";
const DEFAULT_DEV_PORT = 1025;
const DEFAULT_DEV_FROM = "Campus MSOT <no-reply@mirai.test>";

/**
 * Resolve SMTP settings from `SMTP_*` and `MAIL_FROM`.
 * Production requires `SMTP_HOST`, `SMTP_PORT`, and `MAIL_FROM` to be set explicitly.
 * Development and test fall back to local Mailpit (`localhost:1025`) when unset.
 */
export function resolveMailConfig(env: ServerEnv = loadServerEnv()): MailTransportConfig {
  const isProd = env.NODE_ENV === "production";
  const missing: string[] = [];

  const host = env.SMTP_HOST ?? (isProd ? undefined : DEFAULT_DEV_HOST);
  if (!host) missing.push("SMTP_HOST");

  const port = env.SMTP_PORT ?? (isProd ? undefined : DEFAULT_DEV_PORT);
  if (port === undefined) missing.push("SMTP_PORT");

  const from = env.MAIL_FROM ?? (isProd ? undefined : DEFAULT_DEV_FROM);
  if (!from) missing.push("MAIL_FROM");

  if (missing.length > 0) {
    throw new MailConfigError(
      `Mail transport configuration missing required environment variables: ${missing.join(", ")}`,
    );
  }

  const hasUser = Boolean(env.SMTP_USER);
  const hasPass = Boolean(env.SMTP_PASSWORD);
  if (hasUser !== hasPass) {
    throw new MailConfigError(
      "Invalid SMTP configuration: SMTP_USER and SMTP_PASSWORD must either both be set or both be empty",
    );
  }

  return {
    host: host!,
    port: port!,
    secure: port === 465,
    ...(hasUser && hasPass ? { auth: { user: env.SMTP_USER!, pass: env.SMTP_PASSWORD! } } : {}),
    from: from!,
  };
}
