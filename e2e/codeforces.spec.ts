import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { and, eq, sql } from "drizzle-orm";

import { transactionQueue } from "@campus-msot/core/jobs";
import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, seriousAxeViolations, signIn } from "./support/hq";

test("campus admin Codeforces resync is audited, rate limited, and campus scoped", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const { db, pool, env } = openOwnerDb();
  const admin = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.cf.admin.${randomUUID()}@staff.mirai.test`,
  });
  const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "ghaziabad"));
  const [otherCampus] = await db
    .select()
    .from(schema.campus)
    .where(eq(schema.campus.slug, "jaipur"));
  if (!campus || !otherCampus) throw new Error("Expected seeded campuses");
  const [student] = await db
    .insert(schema.student)
    .values({
      campusId: campus.id,
      rollNo: `DEMO-CF-${randomUUID().slice(0, 8)}`,
      fullName: "DEMO Codeforces Student",
      officialEmail: `demo.cf.${randomUUID()}@students.mirai.test`,
      status: "active",
    })
    .returning();
  if (!student) throw new Error("Expected DEMO student");
  const [account] = await db
    .insert(schema.externalAccount)
    .values({
      studentId: student.id,
      platform: "codeforces",
      handle: "Benq",
      handleNormalized: "benq",
      profileUrl: "https://codeforces.com/profile/Benq",
      active: true,
    })
    .returning();
  if (!account) throw new Error("Expected DEMO linked account");
  const boss = transactionQueue(db);
  // Keep this browser test independent of provider availability. The real worker and live adapter
  // are checked separately; this scheduled job exercises duplicate-safe resync queueing.
  const jobId = await boss.send(
    "sync.codeforces.detail",
    { externalAccountId: account.id },
    { singletonKey: account.id, startAfter: 3600 },
  );
  try {
    await db.insert(schema.roleAssignment).values({
      userId: admin.userId,
      role: "campus_admin",
      campusId: campus.id,
      title: "campus_manager",
    });
    await signIn(page, admin);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto(`/admin/students/${student.id}`);
    for (let i = 0; i < 10; i++) {
      await page.getByRole("button", { name: "Resync now", exact: true }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Codeforces sync requested." }),
      ).toBeVisible();
    }
    await page.getByRole("button", { name: "Resync now", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Resync limit reached" })).toContainText(
      "Resync limit reached (10 per hour)",
    );
    const audits = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "codeforces.resync"),
          eq(schema.auditLog.actorUserId, admin.userId),
        ),
      );
    expect(audits).toHaveLength(10);
    expect(audits.every((row) => row.entityId === student.id && row.campusId === campus.id)).toBe(
      true,
    );
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
    ).toBe(false);
    await page.screenshot({
      path: testInfo.outputPath("codeforces-admin-resync.png"),
      fullPage: true,
    });
    await db
      .update(schema.roleAssignment)
      .set({ campusId: otherCampus.id })
      .where(eq(schema.roleAssignment.userId, admin.userId));
    await page.goto(`/admin/students/${student.id}`);
    await expect(page.getByRole("heading", { name: "Page not found", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Resync now", exact: true })).toHaveCount(0);
  } finally {
    if (jobId) await boss.deleteJob("sync.codeforces.detail", jobId);
    await db
      .delete(schema.platformSyncState)
      .where(eq(schema.platformSyncState.externalAccountId, account.id));
    await db.delete(schema.externalAccount).where(eq(schema.externalAccount.id, account.id));
    await db.delete(schema.student).where(eq(schema.student.id, student.id));
    await db.execute(sql`delete from audit_log where actor_user_id = ${admin.userId}`);
    await removeUser(db, admin.userId);
    await pool.end();
  }
});
