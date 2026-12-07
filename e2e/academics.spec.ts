import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, seriousAxeViolations, signIn } from "./support/hq";

test("campus manager SGPA grid: keyboard transaction, validation, history", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const { db, pool, env } = openOwnerDb();
  const suffix = randomUUID().slice(0, 8);
  const [batch] = await db.select().from(schema.batch).limit(1);
  const [session] = await db.select().from(schema.academicSession).limit(1);
  if (!batch || !session) throw new Error("Missing DEMO batch/session");
  const [student] = await db
    .insert(schema.student)
    .values({
      campusId: batch.campusId,
      rollNo: `ACADEMIC-${suffix}`,
      fullName: "DEMO Academic Student",
      officialEmail: `academic.${suffix}@students.mirai.test`,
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
  const user = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `academics-${testInfo.project.name}.${suffix}@staff.mirai.test`.toLowerCase(),
  });
  await db.insert(schema.roleAssignment).values({
    userId: user.userId,
    role: "campus_admin",
    campusId: batch.campusId,
    title: "campus_manager",
  });
  await signIn(page, user);
  await expect(page).toHaveURL(/\/admin$/);
  const url = `/admin/academics?campusId=${batch.campusId}&batchId=${batch.id}&sessionId=${session.id}`;
  const cell = (label: string) =>
    page.getByRole("textbox", { name: `${student.rollNo} ${label}`, exact: true });
  async function save() {
    await page.getByRole("button", { name: "Review changes", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Review SGPA changes" })).toBeVisible();
    await page.getByRole("button", { name: "Save changes", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Review SGPA changes" })).toHaveCount(0);
    await expect(
      page.getByRole("status").filter({ hasText: /Saved \d+ changed values/ }),
    ).toBeVisible();
  }
  try {
    await page.goto(url);
    await expect(page.getByRole("heading", { name: "SGPA", exact: true })).toBeVisible();
    await cell("SGPA").focus();
    await page.keyboard.type("11");
    await expect(cell("SGPA")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("button", { name: "Review changes", exact: true })).toBeDisabled();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("8.5");
    await save();
    const [result] = await db
      .select()
      .from(schema.semesterResult)
      .where(eq(schema.semesterResult.studentId, student.id));
    expect(result?.sgpa).toBe("8.50");
    await page.getByRole("button", { name: `History for ${student.rollNo}` }).click();
    await expect(page.getByRole("dialog")).toContainText("academic.semester.sgpa");
    await page.keyboard.press("Escape");
    await cell("SGPA").evaluate((element) => {
      const data = new DataTransfer();
      data.setData("text/plain", "9.2");
      element.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
    });
    await cell("SGPA").fill("9.2");
    await save();
    await page.reload();
    await expect(cell("SGPA")).toHaveValue("9.2");
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
  } finally {
    await db.delete(schema.semesterResult).where(eq(schema.semesterResult.studentId, student.id));
    await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, student.id));
    await db.delete(schema.student).where(eq(schema.student.id, student.id));
    await removeUser(db, user.userId);
    await pool.end();
  }
});
