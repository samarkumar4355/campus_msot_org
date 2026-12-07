import { createPool } from "./client";
import { MIGRATIONS_TABLE } from "./migrate";
import { assertLocalDisposableDatabase, DISPOSABLE_DB_NAME, UnsafeDatabaseError } from "./url";

/**
 * Drop and recreate the `public` schema and the migrations-journal schema of a LOCAL, DISPOSABLE
 * database (G3): loopback, or a Supabase dev/test project listed in DB_RESET_ALLOWED_PROJECTS. It never drops the database itself, roles or other databases. Run
 * `runMigrations` afterwards.
 *
 * Refuses (throws {@link UnsafeDatabaseError}) unless all of these hold:
 *  1. NODE_ENV is not `production`;
 *  2. the URL host is localhost or 127.0.0.1, or a Supabase project listed in
 *     DB_RESET_ALLOWED_PROJECTS, with no redirecting query parameters;
 *  3. the URL database name ends in `_dev` or `_test`;
 *  4. the server confirms `current_database()` is that same disposable name.
 */
export async function resetLocalDatabase(
  migratorUrl: string,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): Promise<{ database: string }> {
  if (nodeEnv === "production") {
    throw new UnsafeDatabaseError("refused: NODE_ENV is production");
  }
  const target = assertLocalDisposableDatabase(migratorUrl);

  const pool = createPool(migratorUrl, { max: 1, applicationName: "campus-msot-reset" });
  const client = await pool.connect();
  try {
    const { rows } = await client.query<{ db: string }>("SELECT current_database() AS db");
    const actual = rows[0]?.db;
    if (actual !== target.database || !DISPOSABLE_DB_NAME.test(actual)) {
      throw new UnsafeDatabaseError(
        `refused: server reports database "${String(actual)}", expected "${target.database}"`,
      );
    }
    await client.query("BEGIN");
    await client.query('DROP SCHEMA IF EXISTS "pgboss" CASCADE');
    await client.query(`DROP SCHEMA IF EXISTS "${MIGRATIONS_TABLE.schema}" CASCADE`);
    await client.query("DROP SCHEMA IF EXISTS public CASCADE");
    await client.query("CREATE SCHEMA public AUTHORIZATION CURRENT_USER");
    await client.query("COMMENT ON SCHEMA public IS 'standard public schema'");
    await client.query("COMMIT");
    return { database: actual };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
