import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  signInSuperAdmin,
} from "./support/hq";

test("campus rankings stay campus scoped and student detail exposes Coding cards", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { db, pool, env } = openOwnerDb();
  const suffix = randomUUID().slice(0, 8);
  const admin = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `e2e.rankings.${suffix}@staff.mirai.test`,
    name: "E2E Rankings Admin",
  });
  const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "ghaziabad"));
  const [student] = await db
    .select()
    .from(schema.student)
    .where(eq(schema.student.rollNo, "DEMO-001"));
  if (!campus || !student) throw new Error("Expected seeded Ghaziabad and DEMO-001");
  await db.insert(schema.roleAssignment).values({
    userId: admin.userId,
    role: "campus_admin",
    campusId: campus.id,
    title: "campus_manager",
  });
  try {
    await signIn(page, admin);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto("/admin/rankings/leetcode");
    await expect(page.getByRole("heading", { name: "Programming rankings" })).toBeVisible();
    await expect(page.getByText(new RegExp(`${campus.name} · \\d+ active students`))).toBeVisible();
    await expect(page.getByRole("link", { name: "LeetCode" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("link", { name: "Export filtered CSV" })).toHaveAttribute(
      "href",
      /\/api\/v1\/exports\/rankings\.leetcode\.csv\?/,
    );
    await expect(page.getByLabel("Batch")).toBeVisible();
    await expect(
      page.getByTestId("ranking-filters").locator('select[name="campusId"]'),
    ).toHaveCount(0);
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );

    await page.goto(`/admin/students/${student.id}?tab=coding`);
    await expect(page.getByRole("tab", { name: "Coding" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("heading", { name: "LeetCode" })).toBeVisible();
    await expect(page.getByText("Source", { exact: true }).first()).toBeVisible();
  } finally {
    await removeUser(db, admin.userId);
    await pool.end();
  }
});

test("HQ rankings expose campus and batch filters", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const { db, pool, env } = openOwnerDb();
  const user = await signInSuperAdmin(
    page,
    db,
    env.BETTER_AUTH_SECRET!,
    `rankings-${testInfo.project.name}`,
  );
  try {
    await page.goto("/hq/rankings/codeforces");
    await expect(page.getByRole("heading", { name: "Programming rankings" })).toBeVisible();
    await expect(
      page.getByTestId("ranking-filters").locator('select[name="campusId"]'),
    ).toBeVisible();
    await expect(page.getByLabel("Batch")).toBeVisible();
    await expect(page.getByRole("link", { name: "Codeforces" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(await seriousAxeViolations(page)).toEqual([]);
  } finally {
    await removeUser(db, user.userId);
    await pool.end();
  }
});
