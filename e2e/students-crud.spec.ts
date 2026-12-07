/**
 * Prompt 8.3 E2E: student add -> resend activation -> edit -> deactivate -> reactivate ->
 * Activity tab (2-tab limit), cross-campus 404, and HQ transfer (with grant revocation &
 * single active enrolment invariant), plus accessibility at desktop and 390px.
 */
import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  signInSuperAdmin,
  waitForMailText,
} from "./support/hq";

test.describe("Student management CRUD, lifecycle, detail & HQ transfer (Prompt 8.3)", () => {
  test("campus admin: add -> resend activation -> edit -> deactivate -> reactivate -> activity -> cross-campus 404", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { db, pool, env } = openOwnerDb();
    const secret = env.BETTER_AUTH_SECRET!;
    const suffix = randomUUID().slice(0, 6);
    const upperSuffix = suffix.toUpperCase();
    const email = `e2e.add.${testInfo.project.name}.${suffix}@students.mirai.test`.toLowerCase();

    const [ghaziabad] = await db
      .select({ id: schema.campus.id, name: schema.campus.name })
      .from(schema.campus)
      .where(eq(schema.campus.slug, "ghaziabad"));
    const [jaipur] = await db
      .select({ id: schema.campus.id })
      .from(schema.campus)
      .where(eq(schema.campus.slug, "jaipur"));
    if (!ghaziabad || !jaipur) throw new Error("Expected seeded campuses ghaziabad & jaipur.");

    await db
      .insert(schema.allowedEmailDomain)
      .values({ domain: "students.mirai.test", kind: "student", active: true })
      .onConflictDoNothing();

    const [jaipurStudent] = await db
      .select({ id: schema.student.id, fullName: schema.student.fullName })
      .from(schema.student)
      .where(eq(schema.student.campusId, jaipur.id))
      .limit(1);
    if (!jaipurStudent) throw new Error("Expected at least one seeded student in Jaipur.");

    const admin = await provisionUser(db, secret, {
      email: `e2e.crud.ca.${testInfo.project.name}.${suffix}@staff.mirai.test`,
      name: `E2E CRUD CA ${suffix}`,
    });
    await db.insert(schema.roleAssignment).values({
      id: randomUUID(),
      userId: admin.userId,
      role: "campus_admin",
      campusId: ghaziabad.id,
      title: "campus_manager",
    });

    let createdStudentId: string | null = null;

    try {
      await signIn(page, admin);
      await expect(page).toHaveURL(/\/admin$/);

      await page.goto("/admin/students");
      await page.getByRole("link", { name: "Add student" }).click();
      await expect(page).toHaveURL(/\/admin\/students\/new$/);
      expect(await seriousAxeViolations(page)).toEqual([]);

      await page.getByLabel(/Roll number/).fill(`  demo-add-${suffix}  `);
      await page.getByLabel(/Full name/).fill(`E2E Added ${suffix}`);
      await page.getByLabel(/Official email/).fill(email);
      await page.getByLabel(/Track/).fill("Systems");
      await page.getByRole("button", { name: "Add student" }).click();

      await page.waitForURL(/\/admin\/students\/[0-9a-f-]+\?saved=created$/);
      createdStudentId = page.url().match(/\/admin\/students\/([0-9a-f-]+)/)?.[1] ?? null;
      expect(createdStudentId).toBeTruthy();

      await expect(page.getByText("Student added in invited status.")).toBeVisible();
      await expect(page.getByText(`DEMO-ADD-${upperSuffix}`).first()).toBeVisible();

      // Phase 15 adds the read-only summary alongside Coding and the Phase 12 record tabs.
      const tabNames = await page.getByRole("tab").allTextContents();
      expect(tabNames).toEqual([
        "Profile & Roster",
        "Coding",
        "Readiness",
        "Academic summary",
        "Activity",
        "Open Source",
        "Work",
        "Achievements",
        "Certificates",
      ]);
      expect(await seriousAxeViolations(page)).toEqual([]);
      const detailOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(detailOverflow).toBeLessThanOrEqual(0);

      // Resend activation emails the activation link
      await page.getByRole("button", { name: "Resend activation email" }).click();
      await expect(page).toHaveURL(/saved=activation_sent/);
      const mailText = await waitForMailText(email, "Activate");
      expect(mailText).toContain("/activate/verify?token=");

      // Edit student roster
      await page.getByLabel(/Full name/).fill(`E2E Edited ${suffix}`);
      await page.getByLabel(/Track/).fill("Cloud & DevOps");
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page).toHaveURL(/saved=updated/);
      await expect(
        page.getByRole("heading", { level: 1, name: new RegExp(`E2E Edited ${suffix}`) }),
      ).toBeVisible();

      // Deactivate with required reason
      await page.getByLabel(/Reason for deactivating/).fill("Temporary leave");
      await page.getByRole("button", { name: "Deactivate student" }).click();
      await expect(page).toHaveURL(/saved=deactivated/);
      await expect(page.getByText("Deactivated").first()).toBeVisible();

      // Excluded by default from /admin/students (DS-4), visible under Deactivated filter
      await page.goto(`/admin/students?q=DEMO-ADD-${upperSuffix}`);
      await expect(page.getByText(`E2E Edited ${suffix}`)).toHaveCount(0);
      await page.goto(`/admin/students?q=DEMO-ADD-${upperSuffix}&status=inactive`);
      const listView =
        testInfo.project.name === "mobile-390"
          ? page.locator('[data-layout="cards"]')
          : page.locator('[data-layout="table"]');
      await expect(listView.getByText(`E2E Edited ${suffix}`)).toBeVisible();

      // Open detail from list link & reactivate
      await listView.getByRole("link", { name: `E2E Edited ${suffix}` }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/students/${createdStudentId}$`));
      await page.getByLabel(/Reason for reactivating/).fill("Returned to campus");
      await page.getByRole("button", { name: "Reactivate student" }).click();
      await expect(page).toHaveURL(/saved=reactivated/);

      // Activity tab records all actions in audit log
      await page.getByRole("tab", { name: "Activity" }).click();
      const activityList = page.getByTestId("student-activity-list");
      await expect(activityList.getByText("student.create")).toBeVisible();
      await expect(activityList.getByText("student.resend_activation")).toBeVisible();
      await expect(activityList.getByText("student.update")).toBeVisible();
      await expect(activityList.getByText("student.deactivate")).toBeVisible();
      await expect(activityList.getByText("student.reactivate")).toBeVisible();

      // Cross-campus student renders the 404 boundary for campus admin
      await page.goto(`/admin/students/${jaipurStudent.id}`);
      await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
      await expect(page.getByText(jaipurStudent.fullName)).toHaveCount(0);
    } finally {
      if (createdStudentId) {
        await db
          .delete(schema.activationToken)
          .where(eq(schema.activationToken.studentId, createdStudentId));
        await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, createdStudentId));
        await db
          .delete(schema.studentProfile)
          .where(eq(schema.studentProfile.studentId, createdStudentId));
        await db.delete(schema.student).where(eq(schema.student.id, createdStudentId));
      }
      await removeUser(db, admin.userId);
      await pool.end();
    }
  });

  test("HQ: create student with campus selector, transfer across campuses with single active enrolment & grant revocation", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { db, pool, env } = openOwnerDb();
    const secret = env.BETTER_AUTH_SECRET!;
    const suffix = randomUUID().slice(0, 6);
    const upperSuffix = suffix.toUpperCase();

    const [ghaziabad] = await db
      .select({ id: schema.campus.id, name: schema.campus.name })
      .from(schema.campus)
      .where(eq(schema.campus.slug, "ghaziabad"));
    const [jaipur] = await db
      .select({ id: schema.campus.id, name: schema.campus.name })
      .from(schema.campus)
      .where(eq(schema.campus.slug, "jaipur"));
    if (!ghaziabad || !jaipur) throw new Error("Expected seeded campuses.");

    const [gBatch] = await db
      .select({ id: schema.batch.id })
      .from(schema.batch)
      .where(eq(schema.batch.campusId, ghaziabad.id))
      .limit(1);
    const [jBatch] = await db
      .select({ id: schema.batch.id })
      .from(schema.batch)
      .where(eq(schema.batch.campusId, jaipur.id))
      .limit(1);
    if (!gBatch || !jBatch) throw new Error("Expected batches in Ghaziabad and Jaipur.");

    await db
      .insert(schema.allowedEmailDomain)
      .values({ domain: "students.mirai.test", kind: "student", active: true })
      .onConflictDoNothing();

    // Provision an active student in Ghaziabad with an active campus_admin grant
    const stuUser = await provisionUser(db, secret, {
      email: `e2e.trn.${testInfo.project.name}.${suffix}@students.mirai.test`,
      name: `E2E Transfer ${suffix}`,
    });
    const [stu] = await db
      .insert(schema.student)
      .values({
        campusId: ghaziabad.id,
        userId: stuUser.userId,
        rollNo: `DEMO-TRN-${upperSuffix}`,
        fullName: `E2E Transfer ${suffix}`,
        officialEmail: stuUser.email,
        status: "active",
        activatedAt: new Date(),
      })
      .returning();
    await db.insert(schema.studentProfile).values({ studentId: stu!.id, track: "Backend" });
    await db.insert(schema.enrolment).values({
      studentId: stu!.id,
      batchId: gBatch.id,
      startsOn: "2026-07-01",
      isActive: true,
      reason: "admission",
    });
    await db.insert(schema.roleAssignment).values({
      id: randomUUID(),
      userId: stuUser.userId,
      role: "campus_admin",
      campusId: ghaziabad.id,
      title: "president",
    });

    const sa = await signInSuperAdmin(page, db, secret, `hq-crud-${testInfo.project.name}`);

    try {
      // HQ is view-only for students: no add/import controls (transfers stay with HQ).
      await page.goto("/hq/students");
      await expect(page.getByRole("link", { name: "Add student" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Import CSV" })).toHaveCount(0);
      expect(await seriousAxeViolations(page)).toEqual([]);

      // Navigate to the Ghaziabad student with active president grant and transfer to Jaipur
      await page.goto(`/hq/students/${stu!.id}`);
      await expect(page.getByText("Active old-campus admin grant")).toBeVisible();
      expect(await seriousAxeViolations(page)).toEqual([]);

      await page.getByLabel(/Target campus/).selectOption(jaipur.id);
      await page.getByLabel(/Target batch/).selectOption(jBatch.id);
      await page.getByLabel(/Roll number at target campus/).fill(`DEMO-TRN-J-${upperSuffix}`);
      await page.getByLabel(/Reason for transfer/).fill("Transferred to Jaipur cohort");
      await page.getByLabel(/Confirm revoking old-campus/).check();
      await page.getByRole("button", { name: "Transfer student" }).click();

      await expect(page).toHaveURL(/saved=transferred/);
      await expect(page.getByText("Student transferred to the target campus.")).toBeVisible();
      await expect(page.getByText(`DEMO-TRN-J-${upperSuffix}`).first()).toBeVisible();

      // DB invariants: 1 active enrolment at Jaipur, previous closed, old grant revoked
      const enrols = await db
        .select()
        .from(schema.enrolment)
        .where(eq(schema.enrolment.studentId, stu!.id));
      expect(enrols).toHaveLength(2);
      expect(enrols.filter((e) => e.isActive)).toHaveLength(1);
      expect(enrols.find((e) => e.isActive)?.reason).toBe("transfer");

      const activeGrants = await db
        .select()
        .from(schema.roleAssignment)
        .where(
          and(
            eq(schema.roleAssignment.userId, stuUser.userId),
            eq(schema.roleAssignment.role, "campus_admin"),
          ),
        );
      expect(activeGrants[0]?.revokedAt).not.toBeNull();

      // Activity tab shows student.transfer
      await page.getByRole("tab", { name: "Activity" }).click();
      await expect(
        page.getByTestId("student-activity-list").getByText("student.transfer"),
      ).toBeVisible();
    } finally {
      await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, stu!.id));
      await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, stu!.id));
      await db.delete(schema.student).where(eq(schema.student.id, stu!.id));
      await removeUser(db, stuUser.userId);
      await removeUser(db, sa.userId);
      await pool.end();
    }
  });
});
