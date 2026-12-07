import { writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

import { and, eq, sql } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { assertLocalDisposableDatabase, closeDb, getDb, schema } from "@campus-msot/db";

import { enqueueGithubSync } from "../src/sync/github";

const env = loadServerEnv();
if (!env.DATABASE_URL) throw new Error("Local database required");
assertLocalDisposableDatabase(env.DATABASE_URL, { allowed: "dev-or-test" });
const db = getDb();
try {
  const [verified] = await db
    .select()
    .from(schema.externalAccount)
    .where(
      and(
        eq(schema.externalAccount.platform, "github"),
        eq(schema.externalAccount.active, true),
        eq(schema.externalAccount.handleNormalized, "rishav-raj-genx"),
      ),
    )
    .limit(1);
  if (!verified?.ownershipVerifiedAt)
    throw new Error("Owner must verify rishav-raj-genx through the browser first");
  let [second] = await db
    .select()
    .from(schema.externalAccount)
    .where(
      and(
        eq(schema.externalAccount.platform, "github"),
        eq(schema.externalAccount.active, true),
        eq(schema.externalAccount.handleNormalized, "divyanshgupta2580"),
      ),
    )
    .limit(1);
  if (!second)
    second = await db.transaction(async (tx) => {
      const [campus] = await tx
        .select()
        .from(schema.campus)
        .where(eq(schema.campus.slug, "ghaziabad"))
        .limit(1);
      if (!campus) throw new Error("Seed local DEMO data first");
      const [batch] = await tx
        .select()
        .from(schema.batch)
        .where(eq(schema.batch.campusId, campus.id))
        .limit(1);
      if (!batch) throw new Error("Missing DEMO batch");
      const [student] = await tx
        .insert(schema.student)
        .values({
          campusId: campus.id,
          rollNo: "DEMO-GH-SECOND",
          fullName: "DEMO Approved GitHub Sync",
          officialEmail: "demo.github.second@students.mirai.test",
          status: "active",
          activatedAt: new Date(),
        })
        .returning();
      if (!student) throw new Error("DEMO student creation failed");
      await tx.insert(schema.enrolment).values({
        studentId: student.id,
        batchId: batch.id,
        startsOn: "2026-07-01",
        isActive: true,
        reason: "admission",
      });
      await tx
        .insert(schema.studentProfile)
        .values({ studentId: student.id, githubUrl: "https://github.com/Divyanshgupta2580" });
      const [account] = await tx
        .insert(schema.externalAccount)
        .values({
          studentId: student.id,
          platform: "github",
          handle: "Divyanshgupta2580",
          handleNormalized: "divyanshgupta2580",
          profileUrl: "https://github.com/Divyanshgupta2580",
        })
        .returning();
      if (!account) throw new Error("DEMO account creation failed");
      return account;
    });
  const evidence = [];
  for (const account of [verified, second]) {
    for (const pass of ["initial", "incremental"]) {
      const [before] = await db
        .select()
        .from(schema.platformSyncState)
        .where(eq(schema.platformSyncState.externalAccountId, account.id));
      const jobId = await enqueueGithubSync(db, account.studentId);
      const deadline = Date.now() + 180000;
      for (;;) {
        const [state] = await db
          .select()
          .from(schema.platformSyncState)
          .where(eq(schema.platformSyncState.externalAccountId, account.id));
        if (
          state?.status === "ok" &&
          state.lastSuccessAt?.getTime() !== (before?.lastSuccessAt?.getTime() ?? null)
        )
          break;
        if (Date.now() > deadline)
          throw new Error(`Live ${pass} worker timed out for ${account.handle}`);
        await delay(500);
      }
      const [counts] = await db
        .select({
          prs: sql<number>`count(*)::int`,
          uniquePrs: sql<number>`count(distinct ${schema.ghPullRequest.githubId})::int`,
        })
        .from(schema.ghPullRequest)
        .where(eq(schema.ghPullRequest.studentId, account.studentId));
      const [activity] = await db
        .select()
        .from(schema.githubActivityCurrent)
        .where(eq(schema.githubActivityCurrent.studentId, account.studentId));
      const [metrics] = await db
        .select()
        .from(schema.ossMetricsCurrent)
        .where(eq(schema.ossMetricsCurrent.studentId, account.studentId));
      const result = {
        login: account.handle,
        pass,
        jobId,
        prs: counts?.prs,
        uniquePrs: counts?.uniquePrs,
        contributions365d: activity?.contributions365d,
        restrictedContributions365d: activity?.restrictedContributions365d,
        ownershipVerified: account.ownershipVerifiedAt !== null,
        qualifying: metrics?.totalQualifying,
        mergedExternalVerified: metrics?.mergedExternalVerified,
        asOf: activity?.asOf.toISOString(),
      };
      if (result.prs !== result.uniquePrs) throw new Error("PR dedup failed");
      evidence.push(result);
      process.stdout.write(JSON.stringify(result) + "\n");
    }
  }
  writeFileSync(
    new URL("../../../docs/reports/phase-12-live-sync.json", import.meta.url),
    JSON.stringify(
      {
        verifiedLogin: verified.handle,
        ownershipVerifiedAt: verified.ownershipVerifiedAt.toISOString(),
        observedAt: new Date().toISOString(),
        runs: evidence,
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await closeDb();
}
