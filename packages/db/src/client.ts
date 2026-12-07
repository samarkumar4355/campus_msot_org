import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";

import { loadServerEnv } from "@campus-msot/config/env";

import * as schema from "./schema";

export { schema };

/** Typed Drizzle database bound to the full schema. */
export type Database = NodePgDatabase<typeof schema>;
/** A database or an open transaction: anything that can run queries. */
export type Executor = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface PoolOptions {
  /** Maximum connections in this pool. Default 10. */
  max?: number;
  /** Shown in `pg_stat_activity.application_name`. */
  applicationName?: string;
}

/**
 * Create a `pg` pool. Never connects eagerly. Idle-client errors (e.g. the server restarting) are
 * reported instead of crashing the process; the pool discards the broken client.
 */
export function createPool(connectionString: string, options: PoolOptions = {}): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max: options.max ?? 10,
    application_name: options.applicationName ?? "campus-msot",
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on("error", (error) => {
    const code: unknown = "code" in error ? error.code : undefined;
    console.error("[db] idle client error", {
      code: typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code) ? code : "UNCLASSIFIED",
    });
  });
  return pool;
}

export function createDb(pool: pg.Pool): Database {
  return drizzle(pool, { schema });
}

let runtime: { pool: pg.Pool; db: Database } | undefined;

/**
 * The process-wide runtime database (`DATABASE_URL`, role `campus_app`: DML only, no DDL).
 * Created on first use. Throws if `DATABASE_URL` is missing.
 */
export function getDb(): Database {
  if (!runtime) {
    const { DATABASE_URL } = loadServerEnv();
    if (!DATABASE_URL) {
      throw new Error("DATABASE_URL is not set (see .env.example). It is required to use the DB.");
    }
    const pool = createPool(DATABASE_URL, { applicationName: "campus-msot-runtime" });
    runtime = { pool, db: createDb(pool) };
  }
  return runtime.db;
}

/** Close the runtime pool (graceful shutdown, scripts). Safe to call when it was never opened. */
export async function closeDb(): Promise<void> {
  const current = runtime;
  runtime = undefined;
  await current?.pool.end();
}
