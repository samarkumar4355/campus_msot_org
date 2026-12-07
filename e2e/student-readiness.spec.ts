import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { recomputeStudent } from "@campus-msot/core/scoring";
import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, seriousAxeViolations, signIn } from "./support/hq";
import { clearStudentPlatformData } from "./support/platform-cleanup";

test("own readiness overview, detail and next-step links resolve without exposing global ranks", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const user = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.readiness.${tag}@students.mirai.test`,
    name: "DEMO Readiness Student",
  });
  const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "ghaziabad"));
  if (!campus) throw new Error("Expected DEMO campus");
  const [batch] = await db
    .select()
    .from(schema.batch)
    .where(eq(schema.batch.campusId, campus.id))
    .limit(1);
  if (!batch) throw new Error("Expected DEMO batch");
  const [student] = await db
    .insert(schema.student)
    .values({
      userId: user.userId,
      campusId: campus.id,
      fullName: "DEMO Readiness Student",
      officialEmail: user.email,
      rollNo: `DEMO-RDY-${tag}`,
      status: "active",
      activatedAt: new Date(),
    })
    .returning();
  if (!student) throw new Error("Student insert failed");
  try {
    await db.insert(schema.studentProfile).values({
      studentId: student.id,
      githubUrl: `https://github.com/demo-rdy-${tag}`,
      linkedinUrl: `https://www.linkedin.com/in/demo-rdy-${tag}`,
      resumeUrl: `https://drive.google.com/file/d/demo-rdy-${tag}/view`,
      profileCompletedAt: new Date(),
    });
    await db.insert(schema.externalAccount).values([
      {
        studentId: student.id,
        platform: "github",
        handle: `demo-rdy-${tag}`,
        handleNormalized: `demo-rdy-${tag}`,
        profileUrl: `https://github.com/demo-rdy-${tag}`,
        active: true,
      },
      {
        studentId: student.id,
        platform: "leetcode",
        handle: `demo-rdy-${tag}`,
        handleNormalized: `demo-rdy-${tag}`,
        profileUrl: `https://leetcode.com/u/demo-rdy-${tag}/`,
        active: true,
      },
    ]);
    await db.insert(schema.enrolment).values({
      studentId: student.id,
      batchId: batch.id,
      startsOn: "2026-07-01",
      isActive: true,
      reason: "admission",
    });
    await recomputeStudent(student.id, "2026-12-01", db, false);
    await signIn(page, user);
    await expect(page).toHaveURL(/\/app(?:\/|$)/);
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Your readiness" })).toBeVisible();
    await expect(page.getByRole("img", { name: /Readiness score: .* out of 100/ })).toBeVisible();
    await expect(
      page.getByText(/Rank #\d+ of \d+ in your cohort|Cohort rank updating/),
    ).toBeVisible();
    await expect(page.getByText("No snapshot yet")).toBeVisible();
    await expect(page.getByText("No work submitted yet.")).toBeVisible();
    await expect(page.locator("details")).toHaveCount(7);
    const links = page
      .getByRole("region", { name: "Where you can gain the most" })
      .getByRole("link");
    const hrefs = await links.evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLAnchorElement).getAttribute("href")),
    );
    for (const href of hrefs) {
      expect(href).toBeTruthy();
      const response = await page.request.get(href!, { maxRedirects: 0 });
      expect(response.status(), `${href} should resolve without a redirect`).toBe(200);
    }
    expect((await page.content()).includes("msotRank")).toBe(false);
    expect(await seriousAxeViolations(page)).toEqual([]);
    await page.getByRole("link", { name: "View full readiness details" }).click();
    await expect(page).toHaveURL(/\/app\/me\/readiness$/);
    await expect(page.getByRole("heading", { name: "Snapshot timeline" })).toBeVisible();
    await expect(page.getByText("Not attempted — 0 counted").first()).toBeVisible();
    await page.locator("details summary").first().click();
    await expect(page.getByRole("columnheader", { name: "Normalised" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Marks" })).toBeVisible();
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
  } finally {
    await clearStudentPlatformData(db, student.id);
    await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, student.id));
    await db
      .delete(schema.readinessScoreCurrent)
      .where(eq(schema.readinessScoreCurrent.studentId, student.id));
    await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, student.id));
    await db.delete(schema.student).where(eq(schema.student.id, student.id));
    await removeUser(db, user.userId);
    await pool.end();
  }
});
