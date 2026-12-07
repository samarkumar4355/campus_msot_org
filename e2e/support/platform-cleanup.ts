import { eq, inArray, sql } from "drizzle-orm";

import { schema, type Executor } from "@campus-msot/db";

/** Remove only a provisioned test student's platform data, serialized against an active worker. */
export async function clearStudentPlatformData(db: Executor, studentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const accounts = await tx
      .select({ id: schema.externalAccount.id })
      .from(schema.externalAccount)
      .where(eq(schema.externalAccount.studentId, studentId))
      .for("update");
    await tx.execute(
      sql`delete from pgboss.job where name = 'sync.github.student' and data->>'studentId' = ${studentId}`,
    );
    await tx.delete(schema.ghPullRequest).where(eq(schema.ghPullRequest.studentId, studentId));
    await tx
      .delete(schema.ossMetricsCurrent)
      .where(eq(schema.ossMetricsCurrent.studentId, studentId));
    await tx
      .delete(schema.githubActivityCurrent)
      .where(eq(schema.githubActivityCurrent.studentId, studentId));
    await tx
      .delete(schema.githubOauthState)
      .where(eq(schema.githubOauthState.studentId, studentId));
    const ids = accounts.map((account) => account.id);
    if (ids.length > 0) {
      await tx.execute(
        sql`delete from pgboss.job where name = 'sync.codeforces.detail' and data->>'externalAccountId' in (${sql.join(
          ids.map((id) => sql`${id}`),
          sql`, `,
        )})`,
      );
      await tx
        .delete(schema.platformSyncState)
        .where(inArray(schema.platformSyncState.externalAccountId, ids));
      await tx
        .delete(schema.codeforcesCursor)
        .where(inArray(schema.codeforcesCursor.externalAccountId, ids));
    }
    await tx
      .delete(schema.codingMetricsCurrent)
      .where(eq(schema.codingMetricsCurrent.studentId, studentId));
    await tx
      .delete(schema.codingMetricsHistory)
      .where(eq(schema.codingMetricsHistory.studentId, studentId));
    await tx.delete(schema.externalAccount).where(eq(schema.externalAccount.studentId, studentId));
  });
}
