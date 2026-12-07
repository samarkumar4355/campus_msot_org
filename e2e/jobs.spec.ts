import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { and, eq, sql } from "drizzle-orm";

import { transactionQueue } from "@campus-msot/core/jobs";
import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  signInSuperAdmin,
} from "./support/hq";

test("HQ jobs: live queue/heartbeat, audited re-run and campus-admin denial", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const { db, pool, env } = openOwnerDb();
  const sa = await signInSuperAdmin(
    page,
    db,
    env.BETTER_AUTH_SECRET!,
    `jobs-${testInfo.project.name}`,
  );
  const boss = transactionQueue(db);
  const jobId = await boss.send(
    "email.send",
    { importJobId: randomUUID(), campusId: randomUUID(), rowId: randomUUID() },
    { retryLimit: 0, startAfter: 3600 },
  );
  if (!jobId) throw new Error("Failed to prepare the DEMO job.");
  const syncJobId = await boss.send(
    "sync.codeforces.detail",
    { externalAccountId: randomUUID() },
    { retryLimit: 0, startAfter: 3600 },
  );
  if (!syncJobId) throw new Error("Failed to prepare the DEMO sync job.");
  const admin = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.jobs.${randomUUID()}@staff.mirai.test`,
  });
  try {
    await boss.fail("email.send", jobId, { message: "email_delivery_failed" });
    await db.execute(sql`UPDATE pgboss.job SET start_after = now() WHERE id = ${jobId}`);
    await page.goto("/hq/jobs");
    await expect(page.getByRole("heading", { level: 1, name: "Jobs" })).toBeVisible();
    await expect(page.getByTestId("adapter-health")).toContainText("Codeforces");
    await expect(page.getByText(/^Running · Last heartbeat/).first()).toBeVisible();
    const row = page.getByTestId("failed-job").filter({ hasText: jobId });
    await expect(row).toContainText("Email delivery failed");
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
    ).toBe(false);
    await row.getByRole("button", { name: "Re-run" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Job queued for another run." }),
    ).toBeVisible();
    await expect
      .poll(async () => (await boss.findJobs("email.send", { id: jobId }))[0]?.state)
      .toBe("completed");
    const audit = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "jobs.retry"),
          eq(schema.auditLog.entityId, jobId),
          eq(schema.auditLog.actorUserId, sa.userId),
        ),
      );
    expect(audit).toHaveLength(1);
    await boss.fail("sync.codeforces.detail", syncJobId, { message: "job_failed" });
    await db.execute(sql`UPDATE pgboss.job SET start_after = now() WHERE id = ${syncJobId}`);
    await page.goto("/hq/jobs");
    await page
      .getByTestId("failed-job")
      .filter({ hasText: syncJobId })
      .getByRole("button", { name: "Re-run", exact: true })
      .click();
    await expect
      .poll(
        async () => (await boss.findJobs("sync.codeforces.detail", { id: syncJobId }))[0]?.state,
      )
      .toBe("completed");
    expect(
      await db
        .select()
        .from(schema.auditLog)
        .where(
          and(eq(schema.auditLog.action, "jobs.retry"), eq(schema.auditLog.entityId, syncJobId)),
        ),
    ).toHaveLength(1);
    const [campus] = await db.select().from(schema.campus).limit(1);
    if (!campus) throw new Error("Expected a seeded campus.");
    await db.insert(schema.roleAssignment).values({
      userId: admin.userId,
      role: "campus_admin",
      campusId: campus.id,
      title: "campus_manager",
    });
    await page.context().clearCookies();
    await signIn(page, admin);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto("/hq/jobs");
    await expect(page.getByText("You don't have access to this", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Jobs" })).toHaveCount(0);
  } finally {
    await boss.deleteJob("email.send", jobId);
    await boss.deleteJob("sync.codeforces.detail", syncJobId);
    await removeUser(db, admin.userId);
    await removeUser(db, sa.userId);
    await pool.end();
  }
});
