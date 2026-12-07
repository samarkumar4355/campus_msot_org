/**
 * Integration-test harness for code that talks to PostgreSQL (`*.int.test.ts`).
 *
 *   - Tests run against TEST_DATABASE_URL as `campus_app`, the same least-privilege role as the app.
 *   - The Vitest global setup (test/global-setup.ts) migrates the test database once per run.
 *   - Per-test isolation: wrap each test body in {@link withRollback}. Everything it writes is
 *     rolled back, so tests never see each other's rows. Use {@link expectPgError} for statements
 *     that must fail; it runs them in a savepoint so the outer transaction stays usable.
 *   - {@link truncateTables} exists for the rare test that must commit. It connects as the owner and
 *     refuses any database whose name does not end in `_test`.
 *
 * Import from other packages as `@campus-msot/db/test-harness`.
 */
import { TransactionRollbackError } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";

import { createDb, createPool, type Database, type Executor } from "../src/client";
import { assertLocalDisposableDatabase } from "../src/url";

import type pg from "pg";

export type { Executor };

interface TestUrls {
  runtime: string;
  migrator: string;
}

/** Validated test URLs. Throws a helpful error if they are missing or not an allowed `_test` DB. */
export function testDatabaseUrls(): TestUrls {
  const env = loadServerEnv();
  const runtime = env.TEST_DATABASE_URL;
  const migrator = env.TEST_DATABASE_URL_MIGRATOR;
  if (!runtime || !migrator) {
    throw new Error(
      "Integration tests need TEST_DATABASE_URL and TEST_DATABASE_URL_MIGRATOR (see .env.example) " +
        "pointing at the Supabase TEST project (docs/setup/supabase.md).",
    );
  }
  const a = assertLocalDisposableDatabase(runtime, { allowed: "test-only" });
  const b = assertLocalDisposableDatabase(migrator, { allowed: "test-only" });
  if (a.database !== b.database || a.host !== b.host || a.port !== b.port) {
    throw new Error("TEST_DATABASE_URL and TEST_DATABASE_URL_MIGRATOR must point at the same DB");
  }
  return { runtime, migrator };
}

const pools: pg.Pool[] = [];
let runtimeDb: Database | undefined;
let ownerPool: pg.Pool | undefined;

/** Drizzle database on the test DB as `campus_app`. One pool per test file. */
export function testDb(): Database {
  if (!runtimeDb) {
    const pool = createPool(testDatabaseUrls().runtime, {
      max: 4,
      applicationName: "campus-msot-test",
    });
    pools.push(pool);
    runtimeDb = createDb(pool);
  }
  return runtimeDb;
}

/** Raw pool on the test DB as `campus_owner`: catalog checks and guarded truncation only. */
export function testOwnerPool(): pg.Pool {
  if (!ownerPool) {
    ownerPool = createPool(testDatabaseUrls().migrator, {
      max: 1,
      applicationName: "campus-msot-test-owner",
    });
    pools.push(ownerPool);
  }
  return ownerPool;
}

/** Close every pool this file opened. Registered with `afterAll` by test/setup-file.ts. */
export async function closeTestPools(): Promise<void> {
  const open = pools.splice(0);
  runtimeDb = undefined;
  ownerPool = undefined;
  await Promise.all(open.map((pool) => pool.end()));
}

/**
 * Run `fn` inside a transaction on the test DB and ALWAYS roll it back. Returns `fn`'s result.
 */
export async function withRollback<T>(fn: (tx: Executor) => Promise<T>): Promise<T> {
  let finished = false;
  let result: T | undefined;
  try {
    await testDb().transaction(async (tx) => {
      result = await fn(tx);
      finished = true;
      tx.rollback();
    });
  } catch (error) {
    if (!(finished && error instanceof TransactionRollbackError)) throw error;
  }
  return result as T;
}

export interface PgErrorInfo {
  /** SQLSTATE, e.g. 23505 unique_violation, 23514 check_violation, 42501 insufficient_privilege. */
  code: string;
  constraint?: string;
  table?: string;
  message: string;
}

/** Find the PostgreSQL error in a (possibly Drizzle-wrapped) error chain. */
export function pgErrorInfo(error: unknown): PgErrorInfo | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (typeof current === "object" && current !== null) {
      const candidate = current as {
        code?: unknown;
        constraint?: unknown;
        table?: unknown;
        message?: unknown;
        cause?: unknown;
      };
      if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) {
        return {
          code: candidate.code,
          constraint: typeof candidate.constraint === "string" ? candidate.constraint : undefined,
          table: typeof candidate.table === "string" ? candidate.table : undefined,
          message: typeof candidate.message === "string" ? candidate.message : "",
        };
      }
      current = candidate.cause;
    } else {
      break;
    }
  }
  return undefined;
}

/**
 * Assert that `fn` fails with a PostgreSQL error. Runs it in a SAVEPOINT, so the surrounding
 * transaction stays usable afterwards. Returns the error details for further assertions.
 */
export async function expectPgError(
  tx: Executor,
  fn: (sp: Executor) => Promise<unknown>,
  expected: { code: string; constraint?: string },
): Promise<PgErrorInfo> {
  let info: PgErrorInfo | undefined;
  try {
    await tx.transaction(async (sp) => {
      await fn(sp);
    });
  } catch (error) {
    info = pgErrorInfo(error);
    if (!info) throw error;
  }
  if (!info) {
    throw new Error(`expected PostgreSQL error ${expected.code}, but the statement succeeded`);
  }
  if (info.code !== expected.code) {
    throw new Error(`expected SQLSTATE ${expected.code}, got ${info.code}: ${info.message}`);
  }
  if (expected.constraint !== undefined && info.constraint !== expected.constraint) {
    throw new Error(
      `expected constraint "${expected.constraint}", got "${String(info.constraint)}": ${info.message}`,
    );
  }
  return info;
}

/**
 * TRUNCATE the given tables (owner connection). Refuses unless the URL is a local `_test` DB AND
 * the server confirms `current_database()` ends in `_test`.
 */
export async function truncateTables(tables: readonly string[]): Promise<void> {
  if (tables.length === 0) return;
  for (const name of tables) {
    if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`invalid table name: ${name}`);
  }
  const pool = testOwnerPool();
  const { rows } = await pool.query<{ db: string }>("SELECT current_database() AS db");
  const db = rows[0]?.db ?? "";
  if (!db.endsWith("_test")) {
    throw new Error(`refused: truncation is only allowed on a _test database (got "${db}")`);
  }
  await pool.query(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);
}
