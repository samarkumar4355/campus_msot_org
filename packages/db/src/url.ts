/**
 * Connection-URL helpers, including the safety guard for destructive local operations (G3).
 * Pure functions: no I/O, so they are unit-tested without a database.
 */

/** Hosts considered local: loopback, plus the Docker Compose service name. */
export const LOCAL_DB_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "db"];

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
 * Throws {@link UnsafeDatabaseError} unless the URL points at a LOCAL host AND a DISPOSABLE database
 * (name ends in `_dev` or `_test`). Used by `db:reset:local`, truncation helpers and the test
 * harness before anything destructive happens.
 */
export function assertLocalDisposableDatabase(
  rawUrl: string,
  options: { allowed?: "dev-or-test" | "test-only" } = {},
): DatabaseTarget {
  const target = parseDatabaseUrl(rawUrl);
  const url = new URL(rawUrl);

  for (const param of REDIRECTING_PARAMS) {
    if (url.searchParams.has(param)) {
      throw new UnsafeDatabaseError(`refused: URL query parameter "${param}" is not allowed here`);
    }
  }
  if (!LOCAL_DB_HOSTS.includes(target.host)) {
    throw new UnsafeDatabaseError(
      `refused: host "${target.host}" is not local (allowed: ${LOCAL_DB_HOSTS.join(", ")})`,
    );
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
