import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  signInSuperAdmin,
} from "./support/hq";
import { clearStudentPlatformData } from "./support/platform-cleanup";

test("clubs CRUD, join/leave, campus member-list isolation, and HQ landing cards", async ({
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

  const hq = await signInSuperAdmin(
    page,
    db,
    env.BETTER_AUTH_SECRET!,
    `clubs-${testInfo.project.name}`,
  );
  const adminG = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.clubs.ca.${tag}@staff.mirai.test`,
    name: "DEMO Clubs Campus Admin",
  });
  await db.insert(schema.roleAssignment).values({
    userId: adminG.userId,
    role: "campus_admin",
    campusId: ghaziabad.id,
    title: "campus_manager",
  });

  const stuG = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.clubs.stug.${tag}@students.mirai.test`,
    name: `DEMO Clubs Student G ${tag}`,
  });
  const [stuGRow] = await db
    .insert(schema.student)
    .values({
      userId: stuG.userId,
      campusId: ghaziabad.id,
      fullName: `DEMO Clubs Student G ${tag}`,
      officialEmail: stuG.email,
      rollNo: `DEMO-CLG-${tag}`,
      status: "active",
      activatedAt: new Date(),
    })
    .returning();
  if (!stuGRow) throw new Error("Failed to insert Ghaziabad student.");
  await db.insert(schema.studentProfile).values({
    studentId: stuGRow.id,
    githubUrl: `https://github.com/demo-clg-${tag}`,
    linkedinUrl: `https://www.linkedin.com/in/demo-clg-${tag}`,
    resumeUrl: `https://drive.google.com/file/d/demo-clg-${tag}/view`,
    profileCompletedAt: new Date(),
  });
  await db.insert(schema.externalAccount).values([
    {
      studentId: stuGRow.id,
      platform: "github",
      handle: `demo-clg-${tag}`,
      handleNormalized: `demo-clg-${tag}`,
      profileUrl: `https://github.com/demo-clg-${tag}`,
      active: true,
    },
    {
      studentId: stuGRow.id,
      platform: "leetcode",
      handle: `demo-clg-${tag}`,
      handleNormalized: `demo-clg-${tag}`,
      profileUrl: `https://leetcode.com/u/demo-clg-${tag}/`,
      active: true,
    },
  ]);
  await db.insert(schema.enrolment).values({
    studentId: stuGRow.id,
    batchId: batchG.id,
    startsOn: "2026-07-01",
    isActive: true,
    reason: "admission",
  });

  const stuJ = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.clubs.stuj.${tag}@students.mirai.test`,
    name: `DEMO Clubs Student J ${tag}`,
  });
  const [stuJRow] = await db
    .insert(schema.student)
    .values({
      userId: stuJ.userId,
      campusId: jaipur.id,
      fullName: `DEMO Clubs Student J ${tag}`,
      officialEmail: stuJ.email,
      rollNo: `DEMO-CLJ-${tag}`,
      status: "active",
      activatedAt: new Date(),
    })
    .returning();
  if (!stuJRow) throw new Error("Failed to insert Jaipur student.");
  await db.insert(schema.studentProfile).values({
    studentId: stuJRow.id,
    githubUrl: `https://github.com/demo-clj-${tag}`,
    linkedinUrl: `https://www.linkedin.com/in/demo-clj-${tag}`,
    resumeUrl: `https://drive.google.com/file/d/demo-clj-${tag}/view`,
    profileCompletedAt: new Date(),
  });
  await db.insert(schema.externalAccount).values([
    {
      studentId: stuJRow.id,
      platform: "github",
      handle: `demo-clj-${tag}`,
      handleNormalized: `demo-clj-${tag}`,
      profileUrl: `https://github.com/demo-clj-${tag}`,
      active: true,
    },
    {
      studentId: stuJRow.id,
      platform: "leetcode",
      handle: `demo-clj-${tag}`,
      handleNormalized: `demo-clj-${tag}`,
      profileUrl: `https://leetcode.com/u/demo-clj-${tag}/`,
      active: true,
    },
  ]);
  await db.insert(schema.enrolment).values({
    studentId: stuJRow.id,
    batchId: batchJ.id,
    startsOn: "2026-07-01",
    isActive: true,
    reason: "admission",
  });

  const customClubSlug = `demo-ai-guild-${tag}`;
  const cardTitleActive = `DEMO Active Card ${tag}`;
  const cardTitleInactive = `DEMO Hidden Card ${tag}`;

  try {
    // 1. HQ adds one active and one inactive landing card via /hq/settings/landing
    await page.goto("/hq/settings/landing");
    await expect(page.getByRole("heading", { name: "Landing Cards" })).toBeVisible();
    await page.getByRole("textbox", { name: "Title", exact: true }).first().fill(cardTitleActive);
    await page
      .getByRole("textbox", { name: /^Link \(/ })
      .first()
      .fill("/events");
    await page
      .getByRole("textbox", { name: /^Image URL/ })
      .first()
      .fill("https://cdn.mirai.test/card.png");
    await page.getByRole("spinbutton", { name: "Order", exact: true }).first().fill("1");
    await page
      .getByRole("textbox", { name: "Description", exact: true })
      .first()
      .fill("Explore upcoming Mirai public events.");
    await page.getByRole("button", { name: "Add card" }).click();
    await expect(page.getByRole("heading", { level: 3, name: cardTitleActive })).toBeVisible();

    await page.getByRole("textbox", { name: "Title", exact: true }).first().fill(cardTitleInactive);
    await page
      .getByRole("textbox", { name: /^Link \(/ })
      .first()
      .fill("https://events.mirai.test/hidden");
    await page.getByRole("spinbutton", { name: "Order", exact: true }).first().fill("0");
    await page
      .getByRole("textbox", { name: "Description", exact: true })
      .first()
      .fill("Should not render while inactive.");
    await page.getByLabel("Active on landing page").first().uncheck();
    await page.getByRole("button", { name: "Add card" }).click();
    await expect(page.getByRole("heading", { level: 3, name: cardTitleInactive })).toBeVisible();

    const activeCard = page
      .getByRole("heading", { level: 3, name: cardTitleActive })
      .locator("..")
      .locator("..");
    await activeCard
      .getByRole("textbox", { name: "Description", exact: true })
      .fill("Updated by HQ: explore public events.");
    await activeCard.getByRole("button", { name: "Save card" }).click();
    await expect(activeCard.getByRole("status")).toHaveText("Card saved.");

    // 2. Campus Admin creates a campus club on Ghaziabad via /admin/clubs/new
    await page.context().clearCookies();
    await signIn(page, adminG);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto("/admin/clubs/new");
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(`DEMO AI Guild ${tag}`);
    await page.getByLabel("Slug").fill(customClubSlug);
    await page.getByRole("combobox", { name: "Category" }).selectOption("technical");
    await page
      .getByRole("textbox", { name: "Description", exact: true })
      .fill("Campus AI builders collective.");
    await page.getByRole("button", { name: "Create club" }).click();
    await expect(page).toHaveURL(/\/admin\/clubs\/[0-9a-f-]+$/);
    await expect(page.getByText(/Created by DEMO Clubs Campus Admin/)).toBeVisible();

    // 3. Anonymous visitor sees active card on / (not inactive), and is redirected from /app/clubs
    await page.context().clearCookies();
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 3, name: cardTitleActive })).toBeVisible();
    await expect(page.getByText(cardTitleInactive)).toHaveCount(0);
    await expect(page.getByText("Updated by HQ: explore public events.")).toBeVisible();
    await page.goto(`/app/clubs/${customClubSlug}`);
    await expect(page).toHaveURL(/\/login/);

    // 4. Ghaziabad student sees seeded DEMO clubs + new club, joins, views member list, and leaves
    await signIn(page, stuG);
    await expect(page).toHaveURL(/\/app$/);
    await page.goto("/app/clubs");
    await expect(page.getByRole("heading", { name: "Campus Clubs" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Kaizen Tech (DEMO)" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Nexcell (DEMO)" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Khel Society (DEMO)" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Malhar (DEMO)" })).toBeVisible();
    await expect(page.getByRole("link", { name: `DEMO AI Guild ${tag}` })).toBeVisible();

    await page.getByRole("link", { name: `DEMO AI Guild ${tag}` }).click();
    await expect(page).toHaveURL(new RegExp(`/app/clubs/${customClubSlug}$`));
    await page.getByRole("button", { name: "Join club" }).click();
    await expect(page.getByRole("button", { name: "Leave club" })).toBeVisible();
    await expect(page.getByText(`DEMO Clubs Student G ${tag}`)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Members (1)" })).toBeVisible();

    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);

    await page.getByRole("button", { name: "Leave club" }).click();
    await expect(page.getByRole("button", { name: "Join club" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Members (0)" })).toBeVisible();

    // 5. Jaipur student cannot view Ghaziabad's custom club or its member list (404)
    await page.context().clearCookies();
    await signIn(page, stuJ);
    await expect(page).toHaveURL(/\/app$/);
    const crossCampusRes = await page.goto(`/app/clubs/${customClubSlug}`);
    expect([200, 404]).toContain(crossCampusRes?.status());
    await expect(page.getByRole("heading", { name: "Page not found", exact: true })).toBeVisible();
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
    expect(await crossCampusRes!.text()).not.toContain(`DEMO AI Guild ${tag}`);
  } finally {
    await db.delete(schema.club).where(eq(schema.club.slug, customClubSlug));
    await db
      .delete(schema.landingCard)
      .where(inArray(schema.landingCard.title, [cardTitleActive, cardTitleInactive]));
    await db
      .delete(schema.enrolment)
      .where(inArray(schema.enrolment.studentId, [stuGRow.id, stuJRow.id]));
    for (const id of [stuGRow.id, stuJRow.id]) await clearStudentPlatformData(db, id);
    await db
      .delete(schema.studentProfile)
      .where(inArray(schema.studentProfile.studentId, [stuGRow.id, stuJRow.id]));
    await db.delete(schema.student).where(inArray(schema.student.id, [stuGRow.id, stuJRow.id]));
    await removeUser(db, stuG.userId);
    await removeUser(db, stuJ.userId);
    await removeUser(db, adminG.userId);
    await removeUser(db, hq.userId);
    await pool.end();
  }
});
