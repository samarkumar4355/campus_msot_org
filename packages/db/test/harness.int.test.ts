import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { expectPgError, testDb, testOwnerPool, withRollback } from "./harness";

const INSUFFICIENT_PRIVILEGE = "42501";

describe("integration harness smoke test", () => {
  it("connects to a _test database as the non-superuser runtime role", async () => {
    const result = await testDb().execute<{ db: string; usr: string; superuser: boolean }>(
      sql`SELECT current_database() AS db, current_user AS usr,
                 (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS superuser`,
    );
    const row = result.rows[0];
    expect(row?.db).toMatch(/_test$/);
    expect(row?.usr).toBe("campus_app");
    expect(row?.superuser).toBe(false);
  });

  it("the global setup applied the migrations (journal has rows)", async () => {
    const { rows } = await testOwnerPool().query<{ n: string }>(
      "SELECT count(*)::text AS n FROM drizzle.__drizzle_migrations",
    );
    expect(Number(rows[0]?.n)).toBeGreaterThanOrEqual(1);
  });

  it("migration 0000 installed citext and pg_trgm", async () => {
    const result = await testDb().execute<{ ci: boolean; sim: number }>(
      sql`SELECT 'Roll-ABC'::citext = 'roll-abc'::citext AS ci, similarity('campus', 'campos') AS sim`,
    );
    expect(result.rows[0]?.ci).toBe(true);
    expect(Number(result.rows[0]?.sim)).toBeGreaterThan(0);
  });

  it("migration 0000 granted campus_app DML (no TRUNCATE) on future campus_owner tables", async () => {
    const result = await testDb().execute<{ acl: string }>(
      sql`SELECT array_to_string(d.defaclacl, ',') AS acl
            FROM pg_default_acl d
            JOIN pg_roles r ON r.oid = d.defaclrole
            JOIN pg_namespace n ON n.oid = d.defaclnamespace
           WHERE r.rolname = 'campus_owner' AND n.nspname = 'public' AND d.defaclobjtype = 'r'`,
    );
    const acl = result.rows[0]?.acl ?? "";
    expect(acl).toMatch(/campus_app=arwd\//);
    expect(acl).not.toMatch(/campus_app=[a-zA-Z]*D/); // D = TRUNCATE
  });

  it("withRollback discards everything the test did", async () => {
    const inside = await withRollback(async (tx) => {
      await tx.execute(sql`SELECT set_config('campus.harness_probe', 'set', true)`);
      const r = await tx.execute<{ v: string }>(
        sql`SELECT current_setting('campus.harness_probe', true) AS v`,
      );
      return r.rows[0]?.v;
    });
    expect(inside).toBe("set");
    const after = await testDb().execute<{ v: string | null }>(
      sql`SELECT current_setting('campus.harness_probe', true) AS v`,
    );
    expect(after.rows[0]?.v ?? "").toBe("");
  });
});

describe("runtime role cannot run DDL", () => {
  it.each([
    ["CREATE TABLE", sql`CREATE TABLE ddl_probe (id int)`],
    ["CREATE TEMP TABLE", sql`CREATE TEMP TABLE ddl_probe_tmp (id int)`],
    ["CREATE SCHEMA", sql`CREATE SCHEMA ddl_probe`],
    ["CREATE EXTENSION", sql`CREATE EXTENSION IF NOT EXISTS hstore`],
    ["CREATE FUNCTION", sql`CREATE FUNCTION ddl_probe() RETURNS int LANGUAGE sql AS 'SELECT 1'`],
    ["DROP SCHEMA public", sql`DROP SCHEMA public CASCADE`],
    ["DROP EXTENSION", sql`DROP EXTENSION citext`],
  ])("%s is denied (42501)", async (_label, statement) => {
    await withRollback(async (tx) => {
      await expectPgError(tx, (sp) => sp.execute(statement), { code: INSUFFICIENT_PRIVILEGE });
    });
  });
});
