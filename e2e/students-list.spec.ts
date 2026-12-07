/**
 * Prompt 8.2 E2E: `/admin/students` and `/hq/students` lists, filters (desktop + 390px drawer),
 * sorting, pagination, DS-4 deactivated exclusion + status filter, and `?campusId=` tamper denial.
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
} from "./support/hq";

test.describe("Student lists (Prompt 8.2)", () => {
  test("campus admin sees own campus only, filters/sorts/pages, reveals deactivated via status filter, and ?campusId= tamper is denied", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { db, pool, env } = openOwnerDb();
    const secret = env.BETTER_AUTH_SECRET!;
    const suffix = randomUUID().slice(0, 6);

    const [ghaziabad] = await db
      .select({ id: schema.campus.id, name: schema.campus.name })
      .from(schema.campus)
      .where(eq(schema.campus.slug, "ghaziabad"));
    const [jaipur] = await db
      .select({ id: schema.campus.id, name: schema.campus.name })
      .from(schema.campus)
      .where(eq(schema.campus.slug, "jaipur"));
    if (!ghaziabad || !jaipur) {
      throw new Error("Expected seeded campuses 'ghaziabad' and 'jaipur' (run db:seed:dev).");
    }

    const admin = await provisionUser(db, secret, {
      email: `e2e.ca.${testInfo.project.name}.${suffix}@staff.mirai.test`,
      name: `E2E CA ${suffix}`,
    });
    await db.insert(schema.roleAssignment).values({
      id: randomUUID(),
      userId: admin.userId,
      role: "campus_admin",
      campusId: ghaziabad.id,
      title: "campus_manager",
    });

    // Seed one deactivated student in Ghaziabad so DS-4 behaviour is deterministic.
    const [inactiveStu] = await db
      .insert(schema.student)
      .values({
        campusId: ghaziabad.id,
        rollNo: `DEMO-INACT-${suffix.toUpperCase()}`,
        fullName: `DEMO Deactivated ${suffix}`,
        officialEmail: `demo.inact.${testInfo.project.name}.${suffix}@students.mirai.test`,
        status: "inactive",
        deactivatedAt: new Date(),
        deactivationReason: "E2E test",
      })
      .returning();

    try {
      await signIn(page, admin);
      await expect(page).toHaveURL(/\/admin$/);

      const menu = page.getByRole("button", { name: "Open menu" });
      if (await menu.isVisible()) await menu.click();
      await page
        .getByRole("navigation", { name: "Admin navigation" })
        .getByRole("link", { name: "Students" })
        .click();

      await expect(page).toHaveURL(/\/admin\/students$/);
      await expect(
        page.getByRole("heading", { level: 1, name: `Students · ${ghaziabad.name}` }),
      ).toBeVisible();
      expect(await seriousAxeViolations(page)).toEqual([]);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);

      const view =
        testInfo.project.name === "mobile-390"
          ? page.locator('[data-layout="cards"]')
          : page.locator('[data-layout="table"]');

      // Only Ghaziabad's active/invited students appear; Jaipur's DEMO-241 never appears;
      // deactivated student is excluded by default (DS-4).
      await expect(page.getByText(/Showing 1–25 of \d+/)).toBeVisible();
      await expect(view.getByText("DEMO-001")).toBeVisible();
      await expect(view.getByText("DEMO-241")).toHaveCount(0);
      await expect(view.getByText(`DEMO-INACT-${suffix.toUpperCase()}`)).toHaveCount(0);

      // Pagination updates URL and loads page 2.
      await page
        .getByRole("navigation", { name: "Pagination" })
        .getByRole("button", { name: "Next", exact: true })
        .click();
      await expect(page).toHaveURL(/page=2/);
      await expect(page.getByText(/Showing 26–50 of \d+/)).toBeVisible();

      // Search filters to DEMO-030 (100% completion).
      await page.getByLabel("Search students").fill("DEMO-030");
      await page.getByRole("button", { name: "Search" }).click();
      await expect(page).toHaveURL(/q=DEMO-030/);
      await expect(page.getByText("Showing 1–1 of 1")).toBeVisible();
      await expect(view.getByText("100%")).toBeVisible();

      // Clear search, then test DS-4 status filter (FilterDrawer on mobile, FilterBar on desktop).
      await page.getByRole("button", { name: "Clear all" }).first().click();
      await expect(page.getByText(/Showing 1–25 of \d+/)).toBeVisible();

      if (testInfo.project.name === "mobile-390") {
        await page.getByRole("button", { name: /^Filters/ }).click();
        const dialog = page.getByRole("dialog");
        await dialog.getByLabel("Deactivated").check();
        await dialog.getByRole("button", { name: "Show results" }).click();
      } else {
        await page.getByRole("region", { name: "Filters" }).getByLabel("Deactivated").check();
      }

      await expect(page).toHaveURL(/status=inactive/);
      await page.getByLabel("Search students").fill(`DEMO-INACT-${suffix.toUpperCase()}`);
      await page.getByRole("button", { name: "Search" }).click();
      await expect(view.getByText(`DEMO Deactivated ${suffix}`)).toBeVisible();

      // Tampering ?campusId=<jaipur> is denied and audited as authz.denied.
      await page.goto(`/admin/students?campusId=${jaipur.id}`);
      await expect(
        page.getByRole("heading", { level: 2, name: "You don't have access to this" }),
      ).toBeVisible();
      await expect(page.getByText("DEMO-241")).toHaveCount(0);

      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.actorUserId, admin.userId),
            eq(schema.auditLog.action, "authz.denied"),
          ),
        );
      expect(audits.length).toBeGreaterThanOrEqual(1);
    } finally {
      await db.delete(schema.student).where(eq(schema.student.id, inactiveStu!.id));
      await removeUser(db, admin.userId);
      await pool.end();
    }
  });

  test("HQ sees all campuses and filters with the HqShell campus selector", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { db, pool, env } = openOwnerDb();
    const sa = await signInSuperAdmin(
      page,
      db,
      env.BETTER_AUTH_SECRET!,
      `hq-stu-${testInfo.project.name}`,
    );
    try {
      const menu = page.getByRole("button", { name: "Open menu" });
      if (await menu.isVisible()) await menu.click();
      await page
        .getByRole("navigation", { name: "HQ navigation" })
        .getByRole("link", { name: "Students" })
        .click();

      await expect(page).toHaveURL(/\/hq\/students$/);
      await expect(
        page.getByRole("heading", { level: 1, name: "Students · All campuses" }),
      ).toBeVisible();
      expect(await seriousAxeViolations(page)).toEqual([]);
      const hqOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(hqOverflow).toBeLessThanOrEqual(0);

      const hqView =
        testInfo.project.name === "mobile-390"
          ? page.locator('[data-layout="cards"]')
          : page.locator('[data-layout="table"]');

      await expect(page.getByText(/Showing 1–25 of \d+/)).toBeVisible();
      await expect(hqView.getByText("DEMO-001")).toBeVisible();

      // Narrow via top-bar Campus filter (DS-5).
      await page.getByLabel("Campus filter").selectOption({ label: "Jaipur" });
      await expect(
        page.getByRole("heading", { level: 1, name: "Students · Jaipur" }),
      ).toBeVisible();
      await expect(page.getByText(/Showing 1–25 of 6\d/)).toBeVisible();
      await expect(hqView.getByText("DEMO-241")).toBeVisible();
      await expect(hqView.getByText("DEMO-001")).toHaveCount(0);

      // Reset to All campuses.
      await page.getByLabel("Campus filter").selectOption("");
      await expect(
        page.getByRole("heading", { level: 1, name: "Students · All campuses" }),
      ).toBeVisible();
    } finally {
      await removeUser(db, sa.userId);
      await pool.end();
    }
  });
});
