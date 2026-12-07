// pnpm db:seed:dev [--test]  Idempotent DEMO data for local development (runtime role, campus_app).
import { DEMO_BANNER, seedDev } from "../seed/dev";
import { createDb, createPool } from "../src/client";
import { describeDatabaseUrl, resolveTarget, runScript } from "./target";

runScript("db:seed:dev", async () => {
  if (process.env.NODE_ENV === "production") {
    throw new Error("refused: seed:dev creates DEMO data and never runs with NODE_ENV=production");
  }
  const args = process.argv.slice(2);
  const countFlags = args.filter((arg) => arg.startsWith("--students="));
  if (countFlags.length > 1) throw new Error("Pass --students once.");
  const studentCount = countFlags[0]
    ? Number(countFlags[0].slice("--students=".length))
    : undefined;
  const url = resolveTarget(args.filter((arg) => !arg.startsWith("--students="))).runtimeUrl();
  console.log(DEMO_BANNER);
  console.log(`[db:seed:dev] seeding ${describeDatabaseUrl(url)}`);
  const pool = createPool(url, { max: 1, applicationName: "campus-msot-seed" });
  try {
    const counts = await createDb(pool).transaction((tx) => seedDev(tx, { studentCount }));
    console.log("[db:seed:dev] done. DEMO rows now present:", counts);
  } finally {
    await pool.end();
  }
});
