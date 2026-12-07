// pnpm db:seed:prod-bootstrap [--test]  Settings and scoring config v1; never users/students (G5).
// Lives in @campus-msot/core because core owns the typed settings registry (core depends on db).
import { createDb, createPool } from "@campus-msot/db";
import { describeDatabaseUrl, resolveTarget, runScript } from "@campus-msot/db/cli";

import { bootstrapSettings } from "../src/settings/bootstrap";

runScript("db:seed:prod-bootstrap", async () => {
  const url = resolveTarget().runtimeUrl();
  console.log(`[db:seed:prod-bootstrap] settings defaults → ${describeDatabaseUrl(url)}`);
  const pool = createPool(url, { max: 1, applicationName: "campus-msot-seed" });
  try {
    const result = await createDb(pool).transaction((tx) => bootstrapSettings(tx));
    console.log("[db:seed:prod-bootstrap] done", result);
  } finally {
    await pool.end();
  }
});
