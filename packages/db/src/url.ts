/**
 * Connection-URL helpers, including the safety guard for destructive local operations (G3).
 * Pure functions: no I/O, so they are unit-tested without a database.
 *
 * "Local" here means a developer's own dev/test database: either loopback (CI's Postgres service)
 * or a Supabase DEV/TEST project listed in DB_RESET_ALLOWED_PROJECTS (ADR-0009).
 */

/** Loopback hosts, e.g. the Postgres service in CI. */
export const LOCAL_DB_HOSTS: readonly string[] = ["localhost", "127.0.0.1"];

/** A Supabase project ref: the 20-character id in `https://<ref>.supabase.co`. */
const SUPABASE_REF = /^[a-z0-9]{20}$/;

/** Allowed Supabase project refs from DB_RESET_ALLOWED_PROJECTS (comma-separated). */
export function allowedSupabaseProjects(
  raw: string | undefined = process.env.DB_RESET_ALLOWED_PROJECTS,
): string[] {
  return (raw ?? "")
    .split(",")
    .map((ref) => ref.trim())
    .filter((ref) => SUPABASE_REF.test(ref));
}

/**
 * The Supabase project ref of a connection, if it is a Supabase host:
 *  - direct connection: host `db.<ref>.supabase.co`;
 *  - Supavisor pooler: host `*.pooler.supabase.com`, user `<role>.<ref>`.
 */
export function supabaseProjectRef(target: DatabaseTarget): string | undefined {
  const direct = /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(target.host);
  if (direct) return direct[1];
  if (/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(target.host)) {
    const dot = target.user.lastIndexOf(".");
    const ref = dot > 0 ? target.user.slice(dot + 1) : "";
    if (SUPABASE_REF.test(ref)) return ref;
  }
  return undefined;
}

/** A disposable database name ends in `_dev` or `_test`. */
export const DISPOSABLE_DB_NAME = /^[a-z0-9_]+_(dev|test)$/;

/**
 * libpq / pg-connection-string query parameters that can redirect a connection to another host or
 * database than the one in the URL authority and path. A guarded URL must not contain any of them.
 */
const REDIRECTING_PARAMS = ["host", "hostaddr", "port", "dbname", "database", "service"];

export class UnsafeDatabaseError extends Error {
  override name = "UnsafeDatabaseError";
}

export interface DatabaseTarget {
  host: string;
  port: string;
  database: string;
  user: string;
}

/** Parse a postgres:// URL. Throws without echoing the URL (it may contain a password). */
export function parseDatabaseUrl(rawUrl: string): DatabaseTarget {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new UnsafeDatabaseError("not a valid database URL");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new UnsafeDatabaseError("database URL must use postgres:// or postgresql://");
  }
  return {
    host: url.hostname.toLowerCase(),
    port: url.port || "5432",
    database: decodeURIComponent(url.pathname.replace(/^\//, "")),
    user: decodeURIComponent(url.username),
  };
}

/** `user@host:port/database`, never the password. Safe to print. */
export function describeDatabaseUrl(rawUrl: string): string {
  const t = parseDatabaseUrl(rawUrl);
  return `${t.user || "(default user)"}@${t.host}:${t.port}/${t.database}`;
}

/**
 * Throws {@link UnsafeDatabaseError} unless the URL points at a LOCAL host (loopback, or a Supabase
 * project listed in `allowedProjects`) AND a DISPOSABLE database (name ends in `_dev` or `_test`).
 * Used by `db:reset:local`, truncation helpers and the test harness before anything destructive
 * happens.
 */
export function assertLocalDisposableDatabase(
  rawUrl: string,
  options: {
    allowed?: "dev-or-test" | "test-only";
    allowedProjects?: readonly string[];
  } = {},
): DatabaseTarget {
  const target = parseDatabaseUrl(rawUrl);
  const url = new URL(rawUrl);

  for (const param of REDIRECTING_PARAMS) {
    if (url.searchParams.has(param)) {
      throw new UnsafeDatabaseError(`refused: URL query parameter "${param}" is not allowed here`);
    }
  }
  if (!LOCAL_DB_HOSTS.includes(target.host)) {
    const ref = supabaseProjectRef(target);
    // Never honour the allowlist in production, even if the variable leaked into the environment.
    const allowedProjects =
      options.allowedProjects ??
      (process.env.NODE_ENV === "production" ? [] : allowedSupabaseProjects());
    if (!ref || !allowedProjects.includes(ref)) {
      throw new UnsafeDatabaseError(
        `refused: host "${target.host}" is not local (allowed: ${LOCAL_DB_HOSTS.join(", ")}, ` +
          "or a Supabase project listed in DB_RESET_ALLOWED_PROJECTS)",
      );
    }
  }
  const pattern = options.allowed === "test-only" ? /^[a-z0-9_]+_test$/ : DISPOSABLE_DB_NAME;
  if (!pattern.test(target.database)) {
    const want = options.allowed === "test-only" ? "_test" : "_dev or _test";
    throw new UnsafeDatabaseError(
      `refused: database "${target.database}" is not disposable (name must end in ${want})`,
    );
  }
  return target;
}
