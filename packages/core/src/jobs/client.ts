import { sql } from "drizzle-orm";
import { fromDrizzle, PgBoss } from "pg-boss";
import { z } from "zod";

import { JOBS_SCHEMA, JOB_RETRY_POLICY, type Executor } from "@campus-msot/db";

export const emailJobSchema = z.strictObject({
  importJobId: z.uuid(),
  rowId: z.uuid(),
  campusId: z.uuid(),
});
export type EmailJobData = z.output<typeof emailJobSchema>;
export const emailSingletonKey = (data: EmailJobData): string => `import-activation:${data.rowId}`;

/** A transaction-bound client has no pool, scheduler, migrations or background tasks. */
export function transactionQueue(tx: Executor): PgBoss {
  return new PgBoss({
    db: fromDrizzle(tx, sql),
    schema: JOBS_SCHEMA,
    migrate: false,
    createSchema: false,
    supervise: false,
    schedule: false,
    registerInstance: false,
  });
}

export async function enqueue(
  tx: Executor,
  name: "email.send",
  input: EmailJobData,
): Promise<string | null> {
  const data = emailJobSchema.parse(input);
  return transactionQueue(tx).send(name, data, {
    ...JOB_RETRY_POLICY,
    singletonKey: emailSingletonKey(data),
  });
}
