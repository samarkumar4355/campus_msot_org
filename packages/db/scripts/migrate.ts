// pnpm db:migrate [--test]  Apply pending SQL migrations as the owner role (campus_owner).
import { runMigrations } from "../src/migrate";
import { describeDatabaseUrl, resolveTarget, runScript } from "./target";

runScript("db:migrate", async () => {
  const url = resolveTarget().migratorUrl();
  console.log(`[db:migrate] applying migrations to ${describeDatabaseUrl(url)}`);
  await runMigrations(url);
  console.log("[db:migrate] done");
});
