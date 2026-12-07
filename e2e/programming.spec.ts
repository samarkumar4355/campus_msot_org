import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, seriousAxeViolations, signIn } from "./support/hq";
import { clearStudentPlatformData } from "./support/platform-cleanup";

test("AC-CP-01..03 programming leaderboard is scoped, stateful and responsive", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(15_000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const user = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.programming.${tag}@students.mirai.test`,
    name: "DEMO Programming Student",
  });
  let studentId: string | undefined;
  try {
    const [campus] = await db
      .select()
      .from(schema.campus)
      .where(eq(schema.campus.slug, "ghaziabad"));
    const [otherCampus] = await db
      .select()
      .from(schema.campus)
      .where(eq(schema.campus.slug, "jaipur"));
    if (!campus || !otherCampus) throw new Error("Expected seeded campuses");
    const batches = await db
      .select()
      .from(schema.batch)
      .where(eq(schema.batch.campusId, campus.id));
    const batch = batches[0];
    const foreignBatch = batches.find((entry) => entry.id !== batch?.id);
    if (!batch || !foreignBatch) throw new Error("Expected two seeded Ghaziabad batches");

    const [student] = await db
      .insert(schema.student)
      .values({
        userId: user.userId,
        campusId: campus.id,
        rollNo: `DEMO-PROG-${tag}`,
        fullName: "DEMO Programming Student",
        officialEmail: user.email,
        status: "active",
        activatedAt: new Date(),
      })
      .returning();
    if (!student) throw new Error("Failed to create programming student");
    studentId = student.id;
    await db.insert(schema.studentProfile).values({
      studentId,
      githubUrl: `https://github.com/demo-programming-${tag}`,
      linkedinUrl: `https://www.linkedin.com/in/demo-programming-${tag}`,
      resumeUrl: `https://drive.google.com/file/d/demo-programming-${tag}/view`,
      profileCompletedAt: new Date(),
    });
    await db.insert(schema.enrolment).values({
      studentId,
      batchId: batch.id,
      startsOn: "2026-07-01",
      isActive: true,
      reason: "admission",
    });

    const now = new Date();
    for (const platform of ["leetcode", "codeforces", "codechef"] as const) {
      const handle = `demo-${platform}-${tag}`;
      const profileUrl =
        platform === "leetcode"
          ? `https://leetcode.com/u/${handle}/`
          : platform === "codeforces"
            ? `https://codeforces.com/profile/${handle}`
            : `https://www.codechef.com/users/${handle}`;
      const [account] = await db
        .insert(schema.externalAccount)
        .values({ studentId, platform, handle, handleNormalized: handle, profileUrl })
        .returning();
      if (!account) throw new Error(`Failed to create ${platform} account`);
      await db.insert(schema.platformSyncState).values({
        externalAccountId: account.id,
        status: platform === "codeforces" ? "ok" : "manual_verified",
        lastSuccessAt: now,
        nextDueAt: new Date(now.getTime() + 86_400_000),
      });
    }
    await db.insert(schema.codingMetricsCurrent).values([
      {
        studentId,
        platform: "leetcode",
        rating: 3999,
        rankTitle: "Guardian",
        solvedTotal: 60,
        solvedEasy: 20,
        solvedMedium: 20,
        solvedHard: 20,
        contestsCount: 8,
        problemPoints: 120,
        streakCurrent: null,
        fieldAvailability: { streakCurrent: "not_available", globalRank: "not_available" },
        source: "manual",
        verifiedBy: user.userId,
        asOf: now,
      },
      {
        studentId,
        platform: "codeforces",
        rating: 3999,
        maxRating: 4000,
        rankTitle: "Legendary Grandmaster",
        solvedTotal: 321,
        contestsCount: 42,
        lastContestDelta: 0,
        source: "api",
        asOf: now,
      },
      {
        studentId,
        platform: "codechef",
        rating: 3999,
        maxRating: 4000,
        stars: 0,
        solvedTotal: 0,
        contestsCount: 0,
        source: "manual",
        verifiedBy: user.userId,
        asOf: now,
      },
    ]);

    await signIn(page, user);
    await expect(page).toHaveURL(/\/app$/);
    await page.goto("/app/programming");
    await expect(page).toHaveURL(/\/app\/programming\/leetcode$/);
    await expect(page.getByRole("heading", { name: "Programming", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "LeetCode" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByLabel("Ranking metric")).toHaveValue("problemPoints");
    await expect(page.getByTestId("programming-scope")).toContainText("Your cohort:");
    await expect(page.getByText(/You: #\d+ of \d+/)).toBeVisible();
    const ownRow = page.getByTestId("programming-own-row");
    await expect(ownRow).toContainText("You · pinned");
    await expect(ownRow).toContainText("Not available");
    await expect(ownRow).toContainText("Verified by campus team");

    await page.goto(
      `/app/programming/leetcode?campusId=${otherCampus.id}&batchId=${foreignBatch.id}`,
    );
    await expect(page.getByTestId("programming-scope")).toContainText(campus.name);
    await expect(page.getByTestId("programming-scope")).toContainText(batch.label);

    await page.getByRole("link", { name: "Codeforces" }).click();
    await expect(page).toHaveURL(/\/app\/programming\/codeforces$/);
    await expect(page.getByLabel("Ranking metric")).toHaveValue("rating");
    await expect(page.getByTestId("programming-own-row")).toContainText("Legendary Grandmaster");
    await expect(page.getByTestId("programming-own-row")).toContainText("0");

    await page.getByRole("link", { name: "CodeChef" }).click();
    await expect(page).toHaveURL(/\/app\/programming\/codechef$/);
    await expect(page.getByLabel("Ranking metric")).toHaveValue("rating");
    await expect(page.getByTestId("programming-own-row")).toContainText("0 ★");
    const studentLink = page.getByRole("link", { name: "DEMO Programming Student" }).first();
    await studentLink.focus();
    await studentLink.press("Enter");
    await expect(page).toHaveURL(/\/app\/students\//);
    const modal = page.getByRole("dialog");
    await expect(modal).toHaveAccessibleName("DEMO Programming Student");
    await expect(modal.getByRole("link", { name: /CodeChef/ })).toBeVisible();
    const closeButton = modal.getByRole("button", { name: "Close" });
    await closeButton.focus();
    await closeButton.press("Enter");
    await expect(modal).toBeHidden();
    await expect(page).toHaveURL(/\/app\/programming\/codechef$/);

    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
    await page.screenshot({ path: testInfo.outputPath("programming.png"), fullPage: true });
  } finally {
    if (studentId) {
      await clearStudentPlatformData(db, studentId);
      await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, studentId));
      await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, studentId));
      await db.delete(schema.student).where(eq(schema.student.id, studentId));
    }
    await removeUser(db, user.userId);
    await pool.end();
  }
});
