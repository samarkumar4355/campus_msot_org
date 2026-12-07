// pnpm db:reset:local [--test]  Drop and recreate the schema of a LOCAL, DISPOSABLE database (G3).
// Refuses non-local hosts and database names that do not end in _dev or _test. Then run db:migrate.
import { resetLocalDatabase } from "../src/reset";
import { describeDatabaseUrl, resolveTarget, runScript } from "./target";

runScript("db:reset:local", async () => {
  const url = resolveTarget().migratorUrl();
  console.log(`[db:reset:local] resetting schema of ${describeDatabaseUrl(url)}`);
  const { database } = await resetLocalDatabase(url);
  console.log(`[db:reset:local] ${database}: schema dropped and recreated. Next: pnpm db:migrate`);
});
