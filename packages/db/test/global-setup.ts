/**
 * Vitest global setup for the `integration` project: runs ONCE per `pnpm test`, before any
 * `*.int.test.ts` file. Validates the test URLs (loopback or an allowed Supabase project, `_test` database) and applies pending
 * migrations to the test database as `campus_owner`.
 */
import { runMigrations } from "../src/migrate";
import { testDatabaseUrls } from "./harness";

export default async function setup(): Promise<void> {
  const { migrator } = testDatabaseUrls();
  try {
    await runMigrations(migrator);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Could not migrate the test database (${message}). Check TEST_DATABASE_URL_MIGRATOR and docs/setup/supabase.md.`,
    );
  }
}
