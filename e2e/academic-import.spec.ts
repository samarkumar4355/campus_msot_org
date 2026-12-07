import { randomUUID } from "node:crypto";

import { test, expect } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  signInSuperAdmin,
  provisionUser,
  signIn,
  removeUser,
  seriousAxeViolations,
} from "./support/hq";

test("academic import: campus manager uploads SGPA, HQ views read-only, removed marks refused", async ({
  page,
}, testInfo) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(15_000);
  const { db, pool, env } = openOwnerDb();
  const [batch] = await db.select().from(schema.batch).limit(1);
  const [session] = await db
    .select()
    .from(schema.academicSession)
    .where(eq(schema.academicSession.isCurrent, true));
  if (!batch || !session) throw new Error("Missing DEMO references");
  const suffix = randomUUID().slice(0, 8);
  const roll = `DEMO-ACA-${suffix}`;
  const [student] = await db
    .insert(schema.student)
    .values({
      campusId: batch.campusId,
      rollNo: roll,
      fullName: "DEMO Academic Import",
      officialEmail: `academic-import.${suffix}@students.mirai.test`,
      status: "active",
    })
    .returning();
  if (!student) throw new Error("Student missing");
  await db.insert(schema.enrolment).values({
    studentId: student.id,
    batchId: batch.id,
    startsOn: "2026-01-01",
    reason: "admission",
    isActive: true,
  });
  const admin = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `academic-import-admin.${suffix}@staff.mirai.test`,
  });
  await db.insert(schema.roleAssignment).values({
    userId: admin.userId,
    role: "campus_admin",
    campusId: batch.campusId,
    title: "campus_manager",
  });
  let hqUserId: string | null = null;
  try {
    // The campus manager enters SGPA for their own campus.
    await signIn(page, admin);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto("/admin/academics/import");
    await page.getByRole("combobox", { name: "Campus", exact: true }).selectOption(batch.campusId);
    await page.getByRole("combobox", { name: "Batch", exact: true }).selectOption(batch.id);
    await page.getByRole("combobox", { name: "Session", exact: true }).selectOption(session.id);
    await page.getByLabel("CSV file", { exact: true }).setInputFiles({
      name: "sgpa.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(`roll_no,semester_no,sgpa\n${roll},1,9.25\n`),
    });
    await page.getByRole("button", { name: "Upload and preview" }).click();
    await expect(page).toHaveURL(/\/admin\/imports\//);
    const privateJobUrl = page.url();
    await expect(page.getByText("Preview ready: not applied yet", { exact: false })).toBeVisible();
    expect(
      await db
        .select()
        .from(schema.semesterResult)
        .where(eq(schema.semesterResult.studentId, student.id)),
    ).toHaveLength(0);
    await expect(page.getByText("SGPA:", { exact: false })).toBeVisible();
    expect(await seriousAxeViolations(page)).toEqual([]);
    await page.getByRole("button", { name: "Confirm SGPA import" }).click();
    await expect(
      page.getByText("Import applied. SGPA has been updated.", { exact: false }),
    ).toBeVisible();
    const [result] = await db
      .select()
      .from(schema.semesterResult)
      .where(eq(schema.semesterResult.studentId, student.id));
    expect(result?.sgpa).toBe("9.25");
    const audits = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, student.id));
    expect(audits.filter((a) => a.entityType === "academic_cell")).toHaveLength(1);
    await page.goto("/admin/students/import");
    await page.getByLabel(/CSV file/).setInputFiles({
      name: "forbidden.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(`roll_no,cgpa\n${roll},\n`),
    });
    await page.getByRole("button", { name: "Upload and preview" }).click();
    await expect(page.getByText(/keeps only SGPA/)).toBeVisible();
    // HQ reads the same import but cannot confirm anything.
    await page.context().clearCookies();
    const hq = await signInSuperAdmin(
      page,
      db,
      env.BETTER_AUTH_SECRET!,
      `academic-import-${testInfo.project.name}`,
    );
    hqUserId = hq.userId;
    const id = privateJobUrl.split("/").pop()!;
    await page.goto(`/hq/imports/${id}`);
    await expect(page.getByText("HQ is view-only.", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm SGPA import" })).toHaveCount(0);
    const report = await page.request.get(`/api/v1/imports/${id}/report`);
    expect(report.status()).toBe(200);
  } finally {
    const jobs = await db
      .select({ id: schema.importJob.id })
      .from(schema.importJob)
      .where(eq(schema.importJob.createdBy, admin.userId));
    if (jobs.length) {
      await db.delete(schema.importJobRow).where(
        inArray(
          schema.importJobRow.jobId,
          jobs.map((j) => j.id),
        ),
      );
      await db.delete(schema.importJob).where(
        inArray(
          schema.importJob.id,
          jobs.map((j) => j.id),
        ),
      );
    }
    await db.delete(schema.semesterResult).where(eq(schema.semesterResult.studentId, student.id));
    await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, student.id));
    await db.delete(schema.student).where(eq(schema.student.id, student.id));
    if (hqUserId) await removeUser(db, hqUserId);
    await removeUser(db, admin.userId);
    await pool.end();
  }
});
