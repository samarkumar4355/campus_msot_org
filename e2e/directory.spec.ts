import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, seriousAxeViolations, signIn } from "./support/hq";

test("student directory: search, filters, mobile FilterDrawer, cross-campus cards and empty state", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const skillTag = randomUUID().slice(0, 8);
  const isMobile = testInfo.project.name === "mobile-390";
  const priorDirectory = await db
    .select()
    .from(schema.systemSetting)
    .where(eq(schema.systemSetting.key, "directory.crossCampus"));

  const [ghaziabad] = await db
    .select()
    .from(schema.campus)
    .where(eq(schema.campus.slug, "ghaziabad"));
  const [jaipur] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "jaipur"));
  if (!ghaziabad || !jaipur) throw new Error("Expected seeded DEMO campuses.");

  const [batchG] = await db
    .select()
    .from(schema.batch)
    .where(eq(schema.batch.campusId, ghaziabad.id))
    .limit(1);
  const [batchJ] = await db
    .select()
    .from(schema.batch)
    .where(eq(schema.batch.campusId, jaipur.id))
    .limit(1);
  if (!batchG || !batchJ) throw new Error("Expected seeded DEMO batches.");

  const stuG = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.dir.g.${tag}@students.mirai.test`,
    name: `Aarav Dir ${tag}`,
  });
  const [stuGRow] = await db
    .insert(schema.student)
    .values({
      userId: stuG.userId,
      campusId: ghaziabad.id,
      fullName: `Aarav Dir ${tag}`,
      officialEmail: stuG.email,
      rollNo: `DEMO-DIRG-${tag}`,
      phone: "+919111111111",
      status: "active",
      activatedAt: new Date(),
    })
    .returning();

  const stuJ = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.dir.j.${tag}@students.mirai.test`,
    name: `Neha Dir ${tag}`,
  });
  const [stuJRow] = await db
    .insert(schema.student)
    .values({
      userId: stuJ.userId,
      campusId: jaipur.id,
      fullName: `Neha Dir ${tag}`,
      officialEmail: stuJ.email,
      rollNo: `DEMO-DIRJ-${tag}`,
      phone: "+919222222222",
      status: "active",
      activatedAt: new Date(),
    })
    .returning();

  const [inactiveRow] = await db
    .insert(schema.student)
    .values({
      campusId: ghaziabad.id,
      fullName: `Deactivated Dir ${tag}`,
      officialEmail: `demo.dir.off.${tag}@students.mirai.test`,
      rollNo: `DEMO-DIROFF-${tag}`,
      status: "inactive",
      deactivatedAt: new Date(),
      deactivationReason: "E2E test",
    })
    .returning();

  if (!stuGRow || !stuJRow || !inactiveRow) throw new Error("Failed to seed directory students.");

  try {
    await db.insert(schema.enrolment).values([
      {
        studentId: stuGRow.id,
        batchId: batchG.id,
        startsOn: "2025-08-01",
        isActive: true,
        reason: "admission",
      },
      {
        studentId: stuJRow.id,
        batchId: batchJ.id,
        startsOn: "2025-08-01",
        isActive: true,
        reason: "admission",
      },
      {
        studentId: inactiveRow.id,
        batchId: batchG.id,
        startsOn: "2025-08-01",
        isActive: true,
        reason: "admission",
      },
    ]);

    await db.insert(schema.studentProfile).values([
      {
        studentId: stuGRow.id,
        track: "Systems",
        skills: ["Rust", "PostgreSQL"],
        githubUrl: `https://github.com/dir-g-${tag}`,
        linkedinUrl: `https://www.linkedin.com/in/dir-g-${tag}`,
        resumeUrl: `https://drive.google.com/file/d/dir-g-${tag}/view`,
        profileCompletedAt: new Date(),
      },
      {
        studentId: stuJRow.id,
        track: "Full-stack",
        skills: [`Skill_${skillTag}`, "TypeScript"],
        githubUrl: `https://github.com/dir-j-${tag}`,
        linkedinUrl: `https://www.linkedin.com/in/dir-j-${tag}`,
        resumeUrl: `https://drive.google.com/file/d/dir-j-${tag}/view`,
        profileCompletedAt: new Date(),
      },
      {
        studentId: inactiveRow.id,
        track: "Systems",
        skills: [`Skill_${skillTag}`],
      },
    ]);

    await db.insert(schema.externalAccount).values([
      {
        studentId: stuGRow.id,
        platform: "leetcode",
        handle: `dir_g_${tag}`,
        handleNormalized: `dir_g_${tag}`,
        profileUrl: `https://leetcode.com/u/dir_g_${tag}/`,
      },
      {
        studentId: stuJRow.id,
        platform: "codeforces",
        handle: `dir_j_${tag}`,
        handleNormalized: `dir_j_${tag}`,
        profileUrl: `https://codeforces.com/profile/dir_j_${tag}`,
      },
    ]);

    // Anonymous access redirects to /login.
    await page.goto("/app/students");
    await expect(page).toHaveURL(/\/login/);

    await signIn(page, stuG);
    await expect(page).toHaveURL(/\/app$/);

    await page.getByRole("link", { name: "Browse student directory" }).click();
    await expect(page).toHaveURL(/\/app\/students$/);
    await expect(page.getByRole("heading", { name: "Students" })).toBeVisible();

    // Both active students appear across campuses; deactivated student and private fields never appear.
    await expect(page.getByText(`Aarav Dir ${tag}`)).toBeVisible();
    await expect(page.getByText(`Neha Dir ${tag}`)).toBeVisible();
    await expect(page.getByText(`Deactivated Dir ${tag}`)).toHaveCount(0);
    const bodyText = await page.locator("main").innerText();
    expect(bodyText).not.toContain(`DEMO-DIRJ-${tag}`);
    expect(bodyText).not.toContain("+919222222222");
    expect(bodyText).not.toContain(`demo.dir.j.${tag}@students.mirai.test`);

    // Accessibility + no horizontal overflow on desktop and 390 px mobile.
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);

    // Search by skill across campuses.
    await page.getByLabel("Search students").fill(`Skill_${skillTag}`);
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText(`Neha Dir ${tag}`)).toBeVisible();
    await expect(page.getByText(`Aarav Dir ${tag}`)).toHaveCount(0);

    // FilterDrawer on 390 px mobile / FilterBar on desktop -> filter by platform + empty state.
    if (isMobile) {
      await page.getByRole("button", { name: /Filters/ }).click();
      const drawer = page.getByRole("dialog");
      await drawer.getByLabel("Linked platform", { exact: true }).selectOption("leetcode");
      await drawer.getByRole("button", { name: "Show results" }).click();
    } else {
      await page.getByLabel("Linked platform", { exact: true }).selectOption("leetcode");
    }

    await expect(
      page.getByRole("heading", { name: "No students match these filters" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Clear all" }).first().click();
    await expect(page.getByText(`Aarav Dir ${tag}`)).toBeVisible();

    await db
      .insert(schema.systemSetting)
      .values({ key: "directory.crossCampus", value: false })
      .onConflictDoUpdate({ target: schema.systemSetting.key, set: { value: false } });
    await page.goto("/app/students");
    await expect(page.getByText(`Neha Dir ${tag}`)).toHaveCount(0);
    await expect(page.getByText(`Aarav Dir ${tag}`)).toBeVisible();
    const [otherCampusProfile] = await db
      .select({ slug: schema.studentProfile.profileSlug })
      .from(schema.studentProfile)
      .where(eq(schema.studentProfile.studentId, stuJRow.id));
    if (!otherCampusProfile) throw new Error("Expected other-campus profile fixture.");
    await page.goto(`/app/students/${otherCampusProfile.slug}`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
    expect(await page.content()).not.toContain(`Neha Dir ${tag}`);
    expect(await page.content()).not.toContain(stuJ.email);
    expect(await page.content()).not.toContain(`DEMO-DIRJ-${tag}`);

    // Slug regeneration once on /app/me/profile.
    await page.goto("/app/me/profile");
    const slugBefore = await page.getByTestId("profile-slug-value").innerText();
    expect(slugBefore).toMatch(/^\/app\/students\/aarav-[a-z0-9]+-[a-z0-9]{4}$/);
    expect(slugBefore).not.toContain(`DEMO-DIRG-${tag}`.toLowerCase());
    await page.getByRole("button", { name: "Regenerate profile link" }).click();
    await expect(page.getByText("Shareable profile link regenerated.")).toBeVisible();
    const slugAfter = await page.getByTestId("profile-slug-value").innerText();
    expect(slugAfter).not.toBe(slugBefore);
    await expect(
      page.getByRole("button", { name: "Profile link already regenerated" }),
    ).toBeDisabled();
  } finally {
    await db
      .delete(schema.systemSetting)
      .where(eq(schema.systemSetting.key, "directory.crossCampus"));
    if (priorDirectory.length > 0) await db.insert(schema.systemSetting).values(priorDirectory);
    const ids = [stuGRow.id, stuJRow.id, inactiveRow.id];
    await db
      .delete(schema.readinessScoreCurrent)
      .where(inArray(schema.readinessScoreCurrent.studentId, ids));
    await db.delete(schema.enrolment).where(inArray(schema.enrolment.studentId, ids));
    await db.delete(schema.externalAccount).where(inArray(schema.externalAccount.studentId, ids));
    await db.delete(schema.studentProfile).where(inArray(schema.studentProfile.studentId, ids));
    await db.delete(schema.student).where(inArray(schema.student.id, ids));
    await removeUser(db, stuG.userId);
    await removeUser(db, stuJ.userId);
    await pool.end();
  }
});
