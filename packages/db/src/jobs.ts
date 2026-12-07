import { PgBoss } from "pg-boss";

import { createPool } from "./client";
import { JOBS_SCHEMA, JOB_QUEUES, JOB_RETRY_POLICY } from "./job-config";

/** Only migration tooling uses the owner connection. Runtime processes cannot perform DDL. */
export async function migrateJobStorage(connectionString: string): Promise<void> {
  const boss = new PgBoss({
    connectionString,
    schema: JOBS_SCHEMA,
    supervise: false,
    schedule: false,
    registerInstance: false,
  });
  boss.on("error", () => process.stderr.write("[jobs] migration connection error\n"));
  const pool = createPool(connectionString, {
    max: 1,
    applicationName: "campus-msot-jobs-migrate",
  });
  try {
    await boss.start();
    for (const queue of JOB_QUEUES) {
      if (!(await boss.getQueue(queue))) {
        await boss.createQueue(queue, { policy: "exclusive", ...JOB_RETRY_POLICY });
      }
    }
    await pool.query(`
      REVOKE ALL ON SCHEMA pgboss FROM PUBLIC;
      GRANT USAGE ON SCHEMA pgboss TO campus_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pgboss TO campus_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA pgboss TO campus_app;
      GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pgboss TO campus_app;
    `);
  } finally {
    await boss.stop();
    await pool.end();
  }
}
