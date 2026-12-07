import { sql } from "drizzle-orm";

import type { Executor } from "@campus-msot/db";

export async function queuedStudentRecomputes(db: Executor, studentId: string): Promise<number> {
  const result = await db.execute<{ count: number }>(sql`
    SELECT count(*)::int AS count FROM pgboss.job
    WHERE name = 'readiness.recompute.student'
      AND data->>'studentId' = ${studentId}
      AND state IN ('created', 'retry', 'active')
  `);
  return result.rows[0]?.count ?? 0;
}

export async function clearStudentRecomputes(db: Executor, studentId: string): Promise<void> {
  await db.execute(sql`
    DELETE FROM pgboss.job WHERE name = 'readiness.recompute.student'
      AND data->>'studentId' = ${studentId}
  `);
}
