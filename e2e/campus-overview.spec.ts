import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { REPORT_KEYS, REPORT_TITLES } from "@campus-msot/core/list";
import { schema } from "@campus-msot/db";
import {
  makeBatch,
  makeCampus,
  makeExternalAccount,
  makeStudent,
} from "@campus-msot/db/test-fixtures";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  signInSuperAdmin,
} from "./support/hq";

test("campus overview aggregates, every tile destination, mobile layout and HQ selected-campus read-only view", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const campus = await makeCampus(db, {
    slug: `demo-overview-${tag}`,
    name: `DEMO Overview ${tag}`,
  });
  const remoteCampus = await makeCampus(db, {
    slug: `demo-remote-${tag}`,
    name: `DEMO Remote ${tag}`,
  });
  const inactiveCampus = await makeCampus(db, {
    slug: `demo-inactive-${tag}`,
    name: `DEMO Inactive ${tag}`,
    status: "inactive",
  });
  const batch = await makeBatch(db, campus.id, { label: "DEMO Overview batch" });
  const local = await makeStudent(db, campus.id, {
    fullName: `DEMO Local ${tag}`,
    status: "active",
  });
  const invited = await makeStudent(db, campus.id, { status: "invited" });
  const remote = await makeStudent(db, remoteCampus.id, {
    fullName: `DEMO Remote Student ${tag}`,
    status: "active",
  });
  await db.insert(schema.enrolment).values({
    studentId: local.id,
    batchId: batch.id,
    startsOn: "2026-07-01",
    isActive: true,
    reason: "admission",
  });
  await makeExternalAccount(db, local.id, {
    platform: "leetcode",
    handle: `demo_${tag}`,
    handleNormalized: `demo_${tag}`,
    profileUrl: `https://leetcode.com/u/demo_${tag}/`,
  });
  await db.insert(schema.codingMetricsCurrent).values({
    studentId: local.id,
    platform: "leetcode",
    problemPoints: 123,
    rating: 1500,
    source: "api",
    asOf: new Date(),
  });
  const admin = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `overview.${tag}@staff.mirai.test`,
    name: "DEMO Overview Admin",
  });
  await db.insert(schema.roleAssignment).values({
    userId: admin.userId,
    role: "campus_admin",
    campusId: campus.id,
    title: "campus_manager",
  });
  const [work] = await db
    .insert(schema.workItem)
    .values({
      campusId: campus.id,
      studentId: local.id,
      kind: "project",
      title: "DEMO Overview Verification",
      status: "pending",
      submittedAt: new Date(Date.now() - 8 * 86400000),
    })
    .returning();
  if (!work) throw new Error("Missing DEMO work fixture");
  await db.insert(schema.event).values({
    campusId: campus.id,
    slug: `demo-overview-event-${tag}`,
    title: "DEMO Overview Workshop",
    descriptionMd: "DEMO synthetic workshop",
    registrationUrl: "https://example.test/register",
    category: "workshop",
    startsAt: new Date(Date.now() + 86400000),
    endsAt: new Date(Date.now() + 90000000),
    createdBy: admin.userId,
    updatedBy: admin.userId,
  });
  await db.transaction(async (tx) => {
    const [opportunity] = await tx
      .insert(schema.opportunity)
      .values({
        ownerScope: "campus",
        ownerCampusId: campus.id,
        category: "hackathon",
        title: "DEMO Overview Opportunity",
        organiser: "DEMO",
        descriptionMd: "DEMO synthetic opportunity",
        applyUrl: "https://example.test/apply",
        deadlineTz: "Asia/Kolkata",
        deadlineAt: new Date(Date.now() + 2 * 86400000),
        publishStatus: "published",
        createdBy: admin.userId,
        updatedBy: admin.userId,
      })
      .returning();
    if (!opportunity) throw new Error("Missing DEMO opportunity");
    await tx
      .insert(schema.opportunityTargetCampus)
      .values({ opportunityId: opportunity.id, campusId: campus.id });
  });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  try {
    await signIn(page, admin);
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { level: 1, name: campus.name })).toBeVisible();
    const value = (id: string) => page.locator(`[data-overview-tile="${id}"] data`);
    await expect(value("students-total")).toHaveAttribute("value", "2");
    await expect(value("students-active")).toHaveAttribute("value", "1");
    await expect(value("students-invited")).toHaveAttribute("value", "1");
    await expect(value("verification-pending")).toHaveAttribute("value", "1");
    await expect(value("verification-overdue")).toHaveAttribute("value", "1");
    await expect(value("followup-count")).toHaveAttribute("value", "2");
    await page.goto("/admin/reports/readiness");
    await expect(
      page.getByRole("heading", { name: REPORT_TITLES.readiness, exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("region", { name: "Report table" })).toContainText(
      "DEMO Overview batch",
    );
    expect(await page.content()).not.toContain(remote.fullName);
    await page.goto(`/admin/reports/readiness?campusId=${remoteCampus.id}`);
    await expect(
      page.getByText("Campus Admins assigned to this campus.", { exact: false }),
    ).toBeVisible();
    expect(
      (
        await page.request.get(`/api/v1/exports/reports.readiness.csv?campusId=${remoteCampus.id}`)
      ).status(),
    ).toBe(403);
    await page.goto("/hq/reports/readiness");
    await expect(page.locator("[data-report]")).toHaveCount(0);
    await page.goto("/admin");
    await expect(value("schedule-deadlines")).toHaveAttribute("value", "1");
    await expect(value("schedule-events")).toHaveAttribute("value", "1");
    await expect(
      page.getByRole("link", { name: "DEMO Overview Workshop", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "DEMO Overview Opportunity", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Batch readiness figures" }).getByRole("table"),
    ).toContainText("DEMO Overview batch");
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
    expect(await page.content()).not.toContain(remote.fullName);
    await page.screenshot({
      path: `/tmp/p21-overview-${testInfo.project.name}.png`,
      fullPage: true,
    });
    const tiles = page.locator("[data-campus-overview] a");
    const destinations = [
      ...new Set(
        await tiles.evaluateAll((links) =>
          links
            .map((link) => link.getAttribute("href"))
            .filter((href): href is string => href !== null),
        ),
      ),
    ];
    expect(destinations.length).toBeGreaterThan(20);
    for (const destination of destinations) {
      const response = await page.goto(
        destination.startsWith("#") ? `/admin${destination}` : destination,
      );
      expect(response?.status(), destination).toBeLessThan(400);
      await expect(page.locator("h1").last()).toBeVisible();
      await expect(page.locator("h1").last()).not.toHaveText(
        /404|not found|something went wrong|permission required/i,
      );
    }
    await page.goto("/admin/students?needsFollowup=true");
    await expect(page.getByRole("button", { name: "Remove filter Needs follow-up" })).toBeVisible();
    await expect(page.getByRole("link", { name: local.fullName, exact: true })).toBeVisible();
    await page.goto("/admin/verification?status=pending&olderThan=7");
    await expect(page.getByText("DEMO Overview Verification", { exact: true })).toBeVisible();
    await page.goto(`/admin?campusId=${remoteCampus.id}`);
    await expect(page.locator("[data-campus-overview]")).toHaveCount(0);
    expect(await page.content()).not.toContain(remote.fullName);
    await page.goto("/hq/campus-overview");
    await expect(page.locator("[data-campus-overview]")).toHaveCount(0);

    await page.context().clearCookies();
    const hq = await signInSuperAdmin(page, db, env.BETTER_AUTH_SECRET!, `overview-${tag}`);
    try {
      await page.goto("/hq");
      await page.getByLabel("Campus filter").selectOption(campus.id);
      await expect(
        page.getByRole("form", { name: "Analytics filters" }).getByLabel("Campus", { exact: true }),
      ).toHaveValue(campus.id);
      const comparison = page.getByRole("row").filter({
        has: page.getByRole("rowheader", { name: campus.name, exact: true }),
      });
      await expect(comparison.locator('[data-metric="students"]')).toHaveText("2");
      await expect(comparison.locator('[data-metric="leetcodeMedian"]')).toHaveText("123");
      await expect(page.locator(`[data-comparison-campus="${remoteCampus.id}"]`)).toHaveCount(0);
      expect(await seriousAxeViolations(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
        false,
      );
      await page.screenshot({
        path: `/tmp/p22-comparison-${testInfo.project.name}.png`,
        fullPage: true,
      });
      const academicLink = comparison.getByRole("link", { name: "Academic records (audited)" });
      await academicLink.click({ timeout: 15_000 });
      await expect(
        page.getByRole("heading", { name: "Academic records", exact: true }),
      ).toBeVisible();
      await expect
        .poll(
          async () =>
            (
              await db
                .select()
                .from(schema.auditLog)
                .where(eq(schema.auditLog.action, "academic.drilldown"))
            ).filter((row) => row.actorUserId === hq.userId && row.campusId === campus.id).length,
        )
        .toBeGreaterThan(0);
      await page.goto("/hq");
      const filters = page.getByRole("form", { name: "Analytics filters" });
      await filters.getByLabel("Platform", { exact: true }).selectOption("leetcode");
      await filters.getByRole("button", { name: "Apply filters" }).click();
      await expect(comparison.locator('[data-metric="students"]')).toHaveText("1");
      await page.getByLabel("Campus filter").selectOption(remoteCampus.id);
      await expect(page).toHaveURL(new RegExp(`campusId=${remoteCampus.id}`));
      await expect(page.locator(`[data-comparison-campus="${remoteCampus.id}"]`)).toHaveCount(1);
      await expect(comparison).toHaveCount(0);
      await page.getByLabel("Campus filter").selectOption(campus.id);
      await expect(page).toHaveURL(new RegExp(`campusId=${campus.id}`));
      await page.goto("/hq");
      await page
        .getByRole("link", { name: `View ${campus.name} campus overview (read-only)` })
        .click();
      await expect(page).toHaveURL(/\/hq\/campus-overview$/);
      await expect(page.getByText("Mirai HQ · Read-only campus view")).toBeVisible();
      await expect(value("students-total")).toHaveAttribute("value", "2");
      const hqLinks = await page
        .locator("[data-campus-overview] a")
        .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
      for (const href of hqLinks) {
        if (href?.startsWith("#")) continue;
        expect(href).toMatch(/^\/hq\//);
        expect(new URL(href!, "https://example.test").searchParams.get("campusId")).toBe(campus.id);
      }
      await page.goto("/hq/reports");
      await page
        .getByRole("link", { name: `9. ${REPORT_TITLES["action-required"]}`, exact: true })
        .click();
      await expect(page.locator("[data-report-total]")).toHaveText("2 rows");
      await expect(page.getByRole("region", { name: "Report table" })).toContainText(
        local.fullName,
      );
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: "Export filtered CSV" }).click(),
      ]);
      const downloaded = await download.path();
      if (!downloaded) throw new Error("Missing report CSV download");
      const csv = await readFile(downloaded, "utf8");
      expect(csv).toContain(local.fullName);
      expect(csv).not.toContain(remote.fullName);
      expect(csv).toContain("incomplete_profile");
      for (const key of REPORT_KEYS) {
        await page.goto(`/hq/reports/${key}`);
        await expect(
          page.getByRole("heading", { name: REPORT_TITLES[key], exact: true }),
        ).toBeVisible();
        await expect(page.getByRole("region", { name: "Report table" })).toBeVisible();
        await expect(page.getByRole("figure")).toHaveCount(1);
      }
      expect(await seriousAxeViolations(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
        false,
      );
      await page.screenshot({
        path: `/tmp/p22-report9-${testInfo.project.name}.png`,
        fullPage: true,
      });
      await page.getByLabel("Campus filter").selectOption(inactiveCampus.id);
      await expect(page.locator("[data-report-total]")).toHaveText("0 rows");
      await page.goto("/hq/reports/readiness");
      await expect(
        page.getByRole("form", { name: "Analytics filters" }).getByLabel("Campus", { exact: true }),
      ).toHaveValue(inactiveCampus.id);
      await expect(page.locator("[data-report-total]")).toHaveText("0 rows");
      await page.getByLabel("Campus filter").selectOption(campus.id);
      await expect(page.locator("[data-report-total]")).not.toHaveText("0 rows");
      await page.goto("/hq/campus-overview");
      expect(await seriousAxeViolations(page)).toEqual([]);
      await page.getByLabel("Campus filter").selectOption(remoteCampus.id);
      await expect(page.getByRole("heading", { level: 1, name: remoteCampus.name })).toBeVisible();
      await expect(value("students-total")).toHaveAttribute("value", "1");
      await expect(value("verification-pending")).toHaveAttribute("value", "0");
      await page.getByLabel("Campus filter").selectOption("");
      await expect(
        page.getByText("Select one campus in the campus filter to view its overview."),
      ).toBeVisible();
      await expect(page.locator("[data-campus-overview]")).toHaveCount(0);
    } finally {
      await removeUser(db, hq.userId);
    }
    expect(pageErrors).toEqual([]);
  } finally {
    await db.delete(schema.workItem).where(eq(schema.workItem.id, work.id));
    await db.delete(schema.event).where(eq(schema.event.campusId, campus.id));
    await db.delete(schema.opportunity).where(eq(schema.opportunity.ownerCampusId, campus.id));
    await db
      .delete(schema.readinessScoreCurrent)
      .where(inArray(schema.readinessScoreCurrent.studentId, [local.id, invited.id, remote.id]));
    await db
      .delete(schema.codingMetricsCurrent)
      .where(eq(schema.codingMetricsCurrent.studentId, local.id));
    await db.delete(schema.externalAccount).where(eq(schema.externalAccount.studentId, local.id));
    await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, local.id));
    await db
      .delete(schema.student)
      .where(inArray(schema.student.id, [local.id, invited.id, remote.id]));
    await removeUser(db, admin.userId);
    await db.delete(schema.batch).where(eq(schema.batch.id, batch.id));
    await db
      .delete(schema.campus)
      .where(inArray(schema.campus.id, [campus.id, remoteCampus.id, inactiveCampus.id]));
    await pool.end();
  }
});
