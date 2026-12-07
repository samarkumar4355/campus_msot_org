import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, signIn, signInSuperAdmin } from "./support/hq";

test("academic records: HQ SGPA detail and own SGPA record", async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  const { db, pool, env } = openOwnerDb();
  const suffix = randomUUID().slice(0, 8);
  const hq = await signInSuperAdmin(page, db, env.BETTER_AUTH_SECRET!, `academic-read-${suffix}`);
  const [batch] = await db.select().from(schema.batch).limit(1);
  if (!batch) throw new Error("Missing DEMO batch");
  const studentUser = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `academic-self.${suffix}@students.mirai.test`,
  });
  const admin = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `academic-staff.${suffix}@staff.mirai.test`,
  });
  await db.insert(schema.roleAssignment).values({
    userId: admin.userId,
    role: "campus_admin",
    campusId: batch.campusId,
    title: "campus_manager",
  });
  const [student] = await db
    .insert(schema.student)
    .values({
      campusId: batch.campusId,
      userId: studentUser.userId,
      rollNo: `DEMO-AR-${suffix}`,
      fullName: "DEMO Academic Reader",
      officialEmail: studentUser.email,
      status: "active",
    })
    .returning();
  if (!student) throw new Error("Missing student fixture");
  await db.insert(schema.enrolment).values({
    studentId: student.id,
    batchId: batch.id,
    startsOn: "2026-01-01",
    reason: "admission",
    isActive: true,
  });
  await db.insert(schema.studentProfile).values({
    studentId: student.id,
    githubUrl: `https://github.com/academic-${suffix}`,
    linkedinUrl: `https://www.linkedin.com/in/academic-${suffix}`,
    resumeUrl: `https://files.example.test/academic-${suffix}.pdf`,
    profileCompletedAt: new Date(),
  });
  await db.insert(schema.externalAccount).values({
    studentId: student.id,
    platform: "leetcode",
    handle: `academic-${suffix}`,
    handleNormalized: `academic-${suffix}`,
    profileUrl: `https://leetcode.com/u/academic-${suffix}/`,
    active: true,
  });
  const [sgpaSession] = await db.select().from(schema.academicSession).limit(1);
  if (!sgpaSession) throw new Error("Missing DEMO academic session");
  await db.insert(schema.semesterResult).values({
    sessionId: sgpaSession.id,
    studentId: student.id,
    semesterNo: 1,
    sgpa: "8.23",
    updatedBy: hq.userId,
  });
  try {
    await page.goto(`/hq/students/${student.id}?tab=academics`);
    const record = page.getByRole("region", { name: "SGPA", exact: true });
    await expect(record).toContainText("Semester 1: SGPA 8.23");
    await expect(record.getByRole("link", { name: "Open the SGPA grid" })).toBeVisible();

    await page.context().clearCookies();
    await signIn(page, studentUser);
    await expect(page).toHaveURL(/\/app/);
    await page.goto("/app/me/profile");
    const own = page.getByRole("region", { name: "Your SGPA", exact: true });
    await expect(own).toContainText("Semester 1: SGPA 8.23");
    await expect(own.getByRole("button")).toHaveCount(0);
  } finally {
    await db.delete(schema.semesterResult).where(eq(schema.semesterResult.studentId, student.id));
    await db.delete(schema.externalAccount).where(eq(schema.externalAccount.studentId, student.id));
    await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, student.id));
    await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, student.id));
    await db.delete(schema.student).where(eq(schema.student.id, student.id));
    for (const user of [studentUser, admin, hq]) await removeUser(db, user.userId);
    await pool.end();
  }
});
