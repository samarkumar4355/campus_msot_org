import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { recomputeRanks, recomputeStudent } from "@campus-msot/core/scoring";
import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  signInSuperAdmin,
} from "./support/hq";

test("campus readiness stays local; HQ sees both campuses and detail ranks", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const [ghaziabad] = await db
    .select()
    .from(schema.campus)
    .where(eq(schema.campus.slug, "ghaziabad"));
  const [jaipur] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "jaipur"));
  if (!ghaziabad || !jaipur) throw new Error("Expected seeded campuses");
  const [gBatch] = await db
    .select()
    .from(schema.batch)
    .where(eq(schema.batch.campusId, ghaziabad.id))
    .limit(1);
  const [jBatch] = await db
    .select()
    .from(schema.batch)
    .where(eq(schema.batch.campusId, jaipur.id))
    .limit(1);
  if (!gBatch || !jBatch) throw new Error("Expected seeded batches");
  const admin = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `e2e.rdy.admin.${tag}@staff.mirai.test`,
    name: "DEMO Readiness Admin",
  });
  await db.insert(schema.roleAssignment).values({
    userId: admin.userId,
    role: "campus_admin",
    campusId: ghaziabad.id,
    title: "campus_manager",
  });
  const [local, remote] = await db
    .insert(schema.student)
    .values([
      {
        campusId: ghaziabad.id,
        rollNo: `DEMO-RDY-G-${tag}`,
        fullName: "DEMO Readiness Local",
        officialEmail: `rdy.g.${tag}@students.mirai.test`,
        status: "active",
      },
      {
        campusId: jaipur.id,
        rollNo: `DEMO-RDY-J-${tag}`,
        fullName: "DEMO Readiness Remote",
        officialEmail: `rdy.j.${tag}@students.mirai.test`,
        status: "active",
      },
    ])
    .returning();
  if (!local || !remote) throw new Error("Student fixture insert failed");
  await db.insert(schema.enrolment).values([
    {
      studentId: local.id,
      batchId: gBatch.id,
      startsOn: "2026-07-01",
      reason: "admission",
      isActive: true,
    },
    {
      studentId: remote.id,
      batchId: jBatch.id,
      startsOn: "2026-07-01",
      reason: "admission",
      isActive: true,
    },
  ]);
  try {
    await recomputeStudent(local.id, "2026-12-01", db, false);
    await recomputeStudent(remote.id, "2026-12-01", db, false);
    await recomputeRanks(db);
    await signIn(page, admin);
    await expect(page).toHaveURL(/\/admin$/);
    const localResponse = await page.goto("/admin/readiness");
    await expect(page.getByRole("heading", { name: "Readiness overview" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Readiness distribution" })).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Batch readiness table" }).getByRole("table"),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "DEMO Readiness Local" })).toBeVisible();
    await expect(page.getByRole("link", { name: "DEMO Readiness Remote" })).toHaveCount(0);
    expect(await localResponse!.text()).not.toContain("DEMO Readiness Remote");
    const localCsv = await page.request.get("/api/v1/exports/readiness.csv");
    expect(localCsv.status()).toBe(200);
    expect(await localCsv.text()).toContain("DEMO Readiness Local");
    expect(await localCsv.text()).not.toContain("DEMO Readiness Remote");
    await page.goto(`/admin/students/${local.id}?tab=readiness`);
    await expect(page.getByRole("tab", { name: "Readiness" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("region", { name: "Readiness breakdown" })).toContainText(
      "Campus rank:",
    );
    expect((await page.content()).includes("MSOT rank:")).toBe(false);
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
    await page.context().clearCookies();
    const hq = await signInSuperAdmin(
      page,
      db,
      env.BETTER_AUTH_SECRET!,
      `staff-rdy-${testInfo.project.name}-${tag}`,
    );
    try {
      await page.goto("/hq/readiness");
      await expect(page.getByRole("link", { name: "DEMO Readiness Local" })).toBeVisible();
      await expect(page.getByRole("link", { name: "DEMO Readiness Remote" })).toBeVisible();
      await page.goto(`/hq/students/${remote.id}?tab=readiness`);
      await expect(page.getByRole("region", { name: "Readiness breakdown" })).toContainText(
        "MSOT rank:",
      );
    } finally {
      await removeUser(db, hq.userId);
    }
  } finally {
    await db
      .delete(schema.readinessScoreCurrent)
      .where(eq(schema.readinessScoreCurrent.studentId, local.id));
    await db
      .delete(schema.readinessScoreCurrent)
      .where(eq(schema.readinessScoreCurrent.studentId, remote.id));
    await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, local.id));
    await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, remote.id));
    await db.delete(schema.student).where(eq(schema.student.id, local.id));
    await db.delete(schema.student).where(eq(schema.student.id, remote.id));
    await removeUser(db, admin.userId);
    await pool.end();
  }
});
