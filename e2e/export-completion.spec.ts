import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import {
  E2E_PASSWORD,
  openOwnerDb,
  provisionUser,
  removeUser,
  signIn,
  signInSuperAdmin,
} from "./support/hq";
import { parsePdf } from "./support/pdf";

test("HQ list menus and sensitive academic PDF require real re-authentication", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const { db, pool, env } = openOwnerDb();
  const hq = await signInSuperAdmin(
    page,
    db,
    env.BETTER_AUTH_SECRET!,
    `export-coverage-${testInfo.project.name}`,
  );
  try {
    for (const [path, keys] of [
      ["/hq", ["campus.comparison"]],
      ["/hq/campuses", ["campuses"]],
      ["/hq/campuses/ghaziabad", ["sessions", "programs", "batches", "sections", "year-map"]],
      ["/hq/admins", ["admins"]],
      ["/hq/jobs", ["jobs.queues", "jobs.runs", "jobs.failures", "jobs.workers", "jobs.adapters"]],
      ["/hq/settings/landing", ["landing.cards"]],
      ["/hq/clubs", ["clubs"]],
      ["/hq/readiness/snapshots", ["snapshots"]],
    ] as const) {
      await page.goto(path);
      for (const key of keys) {
        const menu = page.locator(`[data-export-list="${key}"]`);
        await expect(menu).toHaveCount(1);
        await expect(menu.getByRole("link").first()).toBeVisible();
        await expect(menu.getByRole("button", { name: "Export PDF", exact: true })).toBeVisible();
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        path,
      ).toBe(true);
    }
    await page.goto("/hq/academics");
    const menu = page.locator('[data-export-list="academics.summary"]');
    await expect(menu.getByRole("button", { name: "Export PDF", exact: true })).toBeVisible();
    await db
      .update(schema.session)
      .set({ createdAt: new Date(Date.now() - 16 * 60_000), reauthAt: null })
      .where(eq(schema.session.userId, hq.userId));
    await menu.getByRole("button", { name: "Export PDF", exact: true }).click();
    await expect(page).toHaveURL(/\/reauth\?/);
    await expect(page.getByRole("heading", { name: "Confirm your identity" })).toBeVisible();
    await page.getByLabel(/^Password/).fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "Confirm identity", exact: true }).click();
    await expect(page).toHaveURL(/\/hq\/academics$/);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page
        .locator('[data-export-list="academics.summary"]')
        .getByRole("button", { name: "Export PDF", exact: true })
        .click(),
    ]);
    const path = await download.path();
    if (!path) throw new Error("Missing academic PDF.");
    await download.saveAs(`/tmp/p23-4-academics-${testInfo.project.name}.pdf`);
    const pdf = await parsePdf(new Uint8Array(await readFile(path)));
    expect(pdf.pages.join(" ")).toContain("Academics summary");
    const audits = await db
      .select({ meta: schema.auditLog.meta })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorUserId, hq.userId));
    expect(audits.map((row) => row.meta)).toContainEqual(
      expect.objectContaining({
        list_key: "academics.summary",
        format: "pdf",
        contains_sensitive: true,
      }),
    );
    await page.screenshot({
      path: `/tmp/p23-3-academic-${testInfo.project.name}.png`,
      fullPage: true,
    });
  } finally {
    await removeUser(db, hq.userId);
    await pool.end();
  }
});

test("student downloads only their own JSON/CSV, shares the daily quota and cannot export lists", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const { db, pool, env } = openOwnerDb();
  const suffix = randomUUID().slice(0, 8);
  const owner = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `export.own.${testInfo.project.name}.${suffix}@students.mirai.test`,
    name: `DEMO Own ${suffix}`,
  });
  const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "ghaziabad"));
  if (!campus) throw new Error("Missing DEMO campus.");
  const students = await db
    .insert(schema.student)
    .values([
      {
        campusId: campus.id,
        userId: owner.userId,
        rollNo: `OWN-${suffix.toUpperCase()}`,
        fullName: `DEMO Subject ${suffix}`,
        officialEmail: owner.email,
        status: "active" as const,
        activatedAt: new Date(),
      },
      {
        campusId: campus.id,
        rollNo: `OTH-${suffix.toUpperCase()}`,
        fullName: `FORBIDDEN Subject ${suffix}`,
        officialEmail: `forbidden.${suffix}@students.mirai.test`,
        status: "active" as const,
      },
    ])
    .returning();
  const own = students.find((student) => student.userId === owner.userId);
  if (!own) throw new Error("Missing own student fixture.");
  await db.insert(schema.studentProfile).values({ studentId: own.id, bio: "=1+1" });
  try {
    await signIn(page, owner);
    await expect(page).toHaveURL(/\/app\/onboarding$/);
    await page.goto("/app/me/settings");
    await expect(page.getByRole("heading", { name: "Download my data" })).toBeVisible();
    const [jsonDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download JSON", exact: true }).click(),
    ]);
    const jsonPath = await jsonDownload.path();
    if (!jsonPath) throw new Error("Missing own JSON.");
    const text = await readFile(jsonPath, "utf8");
    expect(text).toContain(own.id);
    expect(text).toContain(own.fullName);
    expect(text).not.toContain(`FORBIDDEN Subject ${suffix}`);
    expect(text).not.toContain("passwordHash");
    const [csvDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download CSV", exact: true }).click(),
    ]);
    const csvPath = await csvDownload.path();
    if (!csvPath) throw new Error("Missing own CSV.");
    const csv = await readFile(csvPath, "utf8");
    expect(csv).toContain(own.fullName);
    expect(csv).toContain("'=1+1");
    expect(csv).not.toContain(`FORBIDDEN Subject ${suffix}`);
    const third = await page.request.post("/api/v1/me/export", {
      data: { format: "json" },
      headers: { origin: new URL(page.url()).origin },
    });
    expect(third.status()).toBe(200);
    const [limited] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/v1/me/export") && response.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Download CSV", exact: true }).click(),
    ]);
    expect(limited.status()).toBe(429);
    await expect(
      page.getByText("You can download your data three times per IST day.", { exact: true }),
    ).toBeVisible();
    expect((await page.request.get("/api/v1/exports/students.csv")).status()).toBe(403);
    expect(
      (
        await page.request.post("/api/v1/exports/students/pdf", {
          data: {},
          headers: { origin: new URL(page.url()).origin },
        })
      ).status(),
    ).toBe(403);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: `/tmp/p23-3-own-${testInfo.project.name}.png`, fullPage: true });
  } finally {
    await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, own.id));
    await db.delete(schema.student).where(
      inArray(
        schema.student.id,
        students.map((student) => student.id),
      ),
    );
    await removeUser(db, owner.userId);
    await pool.end();
  }
});
