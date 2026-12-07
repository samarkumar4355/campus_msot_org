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

test("events: HQ view-only, public events, speaker consent, campus isolation, /app/events and CSV export", async ({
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
    `events-${testInfo.project.name}`,
  );
  const adminG = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.events.ca.${tag}@staff.mirai.test`,
    name: "DEMO Events Campus Admin",
  });
  await db.insert(schema.roleAssignment).values({
    userId: adminG.userId,
    role: "campus_admin",
    campusId: ghaziabad.id,
    title: "campus_manager",
  });

  const stuG = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.events.stug.${tag}@students.mirai.test`,
    name: "DEMO Events Student G",
  });
  const [stuGRow] = await db
    .insert(schema.student)
    .values({
      userId: stuG.userId,
      campusId: ghaziabad.id,
      fullName: "DEMO Events Student G",
      officialEmail: stuG.email,
      rollNo: `DEMO-EVG-${tag}`,
      status: "active",
      activatedAt: new Date(),
    })
    .returning();
  if (!stuGRow) throw new Error("Failed to insert Ghaziabad student.");
  await db.insert(schema.studentProfile).values({
    studentId: stuGRow.id,
    githubUrl: `https://github.com/demo-evg-${tag}`,
    linkedinUrl: `https://www.linkedin.com/in/demo-evg-${tag}`,
    resumeUrl: `https://drive.google.com/file/d/demo-evg-${tag}/view`,
    profileCompletedAt: new Date(),
  });
  await db.insert(schema.externalAccount).values([
    {
      studentId: stuGRow.id,
      platform: "github",
      handle: `demo-evg-${tag}`,
      handleNormalized: `demo-evg-${tag}`,
      profileUrl: `https://github.com/demo-evg-${tag}`,
      active: true,
    },
    {
      studentId: stuGRow.id,
      platform: "leetcode",
      handle: `demo-evg-${tag}`,
      handleNormalized: `demo-evg-${tag}`,
      profileUrl: `https://leetcode.com/u/demo-evg-${tag}/`,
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
    email: `demo.events.stuj.${tag}@students.mirai.test`,
    name: "DEMO Events Student J",
  });
  const [stuJRow] = await db
    .insert(schema.student)
    .values({
      userId: stuJ.userId,
      campusId: jaipur.id,
      fullName: "DEMO Events Student J",
      officialEmail: stuJ.email,
      rollNo: `DEMO-EVJ-${tag}`,
      status: "active",
      activatedAt: new Date(),
    })
    .returning();
  if (!stuJRow) throw new Error("Failed to insert Jaipur student.");
  await db.insert(schema.studentProfile).values({
    studentId: stuJRow.id,
    githubUrl: `https://github.com/demo-evj-${tag}`,
    linkedinUrl: `https://www.linkedin.com/in/demo-evj-${tag}`,
    resumeUrl: `https://drive.google.com/file/d/demo-evj-${tag}/view`,
    profileCompletedAt: new Date(),
  });
  await db.insert(schema.externalAccount).values([
    {
      studentId: stuJRow.id,
      platform: "github",
      handle: `demo-evj-${tag}`,
      handleNormalized: `demo-evj-${tag}`,
      profileUrl: `https://github.com/demo-evj-${tag}`,
      active: true,
    },
    {
      studentId: stuJRow.id,
      platform: "leetcode",
      handle: `demo-evj-${tag}`,
      handleNormalized: `demo-evj-${tag}`,
      profileUrl: `https://leetcode.com/u/demo-evj-${tag}/`,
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

  const publicConsentSlug = `demo-public-consent-${tag}`;
  const publicNoConsentSlug = `demo-public-noconsent-${tag}`;
  const membersCampusSlug = `demo-members-campus-${tag}`;
  const createdSlugs = [publicConsentSlug, publicNoConsentSlug, membersCampusSlug];

  try {
    // HQ is view-only: no "New event" control. The campus manager creates the events.
    await page.goto("/hq/events");
    await expect(page.getByRole("heading", { name: "Events", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "New event" })).toHaveCount(0);
    await page.context().clearCookies();
    await signIn(page, adminG);
    await expect(page).toHaveURL(/\/admin$/);

    // 1. Campus manager creates a public webinar WITH speaker consent
    await page.goto("/admin/events/new");
    await expect(page.getByRole("heading", { name: "New event" })).toBeVisible();
    await page.getByLabel("Title").fill(`DEMO Public Webinar ${tag}`);
    await page.getByLabel("Slug").fill(publicConsentSlug);
    await page.getByLabel("Category").selectOption("webinar");
    await page.getByLabel("Visibility").selectOption("public");
    await page.getByLabel("Registration URL (HTTPS)").fill("https://events.mirai.test/webinar");
    await page.getByLabel("Starts at (IST)").fill("2028-03-15T16:00");
    await page.getByLabel("Ends at (IST)").fill("2028-03-15T17:30");
    await page.getByLabel("Speaker name (optional)").fill(`Dr. Consented ${tag}`);
    await page.getByLabel(/Speaker consents/).check();
    await page.getByLabel("Description").fill("Open public webinar on distributed systems.");
    await page.getByRole("button", { name: "Create event" }).click();
    await expect(page).toHaveURL(/\/admin\/events\/[0-9a-f-]+$/);

    // 2. A public event WITHOUT speaker consent
    await page.goto("/admin/events/new");
    await page.getByLabel("Title").fill(`DEMO Open Contest ${tag}`);
    await page.getByLabel("Slug").fill(publicNoConsentSlug);
    await page.getByLabel("Category").selectOption("contest");
    await page.getByLabel("Visibility").selectOption("public");
    await page.getByLabel("Registration URL (HTTPS)").fill("https://events.mirai.test/contest");
    await page.getByLabel("Starts at (IST)").fill("2028-03-20T18:00");
    await page.getByLabel("Ends at (IST)").fill("2028-03-20T20:00");
    await page.getByLabel("Speaker name (optional)").fill(`Hidden Speaker ${tag}`);
    await page.getByLabel("Description").fill("Public coding contest without speaker consent.");
    await page.getByRole("button", { name: "Create event" }).click();
    await expect(page).toHaveURL(/\/admin\/events\/[0-9a-f-]+$/);
    // All-campus events exist from before HQ became view-only; seed these two that way.
    await db
      .update(schema.event)
      .set({ campusId: null })
      .where(inArray(schema.event.slug, [publicConsentSlug, publicNoConsentSlug]));

    // 3. Campus Admin creates a members-only event on Ghaziabad via /admin/events/new and exports CSV
    await page.context().clearCookies();
    await signIn(page, adminG);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto("/admin/events/new");
    await page.getByLabel("Title").fill(`DEMO Ghaziabad Workshop ${tag}`);
    await page.getByLabel("Slug").fill(membersCampusSlug);
    await page.getByLabel("Category").selectOption("workshop");
    await page.getByLabel("Visibility").selectOption("members");
    await page.getByLabel("Registration URL (HTTPS)").fill("https://events.mirai.test/workshop");
    await page.getByLabel("Starts at (IST)").fill("2028-02-10T14:00");
    await page.getByLabel("Ends at (IST)").fill("2028-02-10T16:00");
    await page.getByLabel("Description").fill("Campus-only hands-on workshop.");
    await page.getByRole("button", { name: "Create event" }).click();
    await expect(page).toHaveURL(/\/admin\/events\/[0-9a-f-]+$/);

    const csvRes = await page.request.get("/api/v1/exports/events.csv");
    expect(csvRes.status()).toBe(200);
    const csvBody = await csvRes.text();
    expect(csvBody).toContain(`DEMO Ghaziabad Workshop ${tag}`);
    expect(csvBody).not.toContain(`DEMO Public Webinar ${tag}`);

    // 4. Anonymous visitor opens /events and /events/[slug] (AC-PUB-09)
    await page.context().clearCookies();
    await page.goto("/events");
    await expect(page).toHaveURL(/\/events$/);
    await expect(page.getByRole("heading", { name: "Public Events" })).toBeVisible();
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
    await expect(page.getByRole("link", { name: `DEMO Public Webinar ${tag}` })).toBeVisible();
    await expect(page.getByRole("link", { name: `DEMO Open Contest ${tag}` })).toBeVisible();
    await expect(page.getByText(`Dr. Consented ${tag}`)).toBeVisible();
    await expect(page.getByText(`Hidden Speaker ${tag}`)).toHaveCount(0);
    await expect(page.getByText(`DEMO Ghaziabad Workshop ${tag}`)).toHaveCount(0);
    await expect(page.getByTestId("event-local-time").first()).toBeVisible();
    const publicHtml = await page.content();
    for (const privateValue of [
      stuG.email,
      stuJ.email,
      `DEMO-EVG-${tag}`,
      `DEMO-EVJ-${tag}`,
      "DEMO Events Student G",
      "DEMO Events Student J",
      `Hidden Speaker ${tag}`,
    ]) {
      expect(publicHtml).not.toContain(privateValue);
    }

    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);

    // Detail page for public event
    await page.getByRole("link", { name: `DEMO Public Webinar ${tag}` }).click();
    await expect(page).toHaveURL(new RegExp(`/events/${publicConsentSlug}$`));
    await expect(page.getByRole("heading", { name: `DEMO Public Webinar ${tag}` })).toBeVisible();
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
    await expect(page.getByText(`Dr. Consented ${tag}`)).toBeVisible();
    await expect(page.getByRole("link", { name: /Register for event/ })).toBeVisible();

    // Public detail for non-consented speaker hides speaker
    await page.goto(`/events/${publicNoConsentSlug}`);
    await expect(page.getByText(`Hidden Speaker ${tag}`)).toHaveCount(0);

    // Members-only event returns 404 anonymously and is absent from sitemap.xml
    const memberRes = await page.goto(`/events/${membersCampusSlug}`);
    expect([200, 404]).toContain(memberRes?.status());
    await expect(page.getByRole("heading", { name: "Page not found", exact: true })).toBeVisible();
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
    expect(await memberRes!.text()).not.toContain(`DEMO Ghaziabad Workshop ${tag}`);
    expect(await page.content()).not.toContain(`DEMO Ghaziabad Workshop ${tag}`);
    const sitemapRes = await page.request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain(`/events/${publicConsentSlug}`);
    expect(sitemapXml).not.toContain(membersCampusSlug);
    await page.goto("/app/events");
    await expect(page).toHaveURL(/\/login/);
    expect(await page.content()).not.toContain(`DEMO Ghaziabad Workshop ${tag}`);

    // 5. Signed-in Ghaziabad student sees own campus + global on /app/events; CSV export returns 403
    await signIn(page, stuG);
    await expect(page).toHaveURL(/\/app$/);
    await page.goto("/app/events");
    await expect(page.getByRole("heading", { name: /Campus & Global Events/ })).toBeVisible();
    await expect(page.getByText(`DEMO Ghaziabad Workshop ${tag}`)).toBeVisible();
    await expect(page.getByText(`DEMO Public Webinar ${tag}`)).toBeVisible();
    const stuCsvRes = await page.request.get("/api/v1/exports/events.csv");
    expect(stuCsvRes.status()).toBe(403);

    // 6. Signed-in Jaipur student sees global event, NOT Ghaziabad members-only event
    await page.context().clearCookies();
    await signIn(page, stuJ);
    await expect(page).toHaveURL(/\/app$/);
    await page.goto("/app/events");
    await expect(page.getByText(`DEMO Public Webinar ${tag}`)).toBeVisible();
    await expect(page.getByText(`DEMO Ghaziabad Workshop ${tag}`)).toHaveCount(0);
  } finally {
    await db.delete(schema.event).where(inArray(schema.event.slug, createdSlugs));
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
