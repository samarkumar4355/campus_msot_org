import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { runOpportunityLifecycle } from "@campus-msot/core/opportunities";
import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, signIn, signInSuperAdmin } from "./support/hq";

test("manual opportunities: campus ownership and HQ selected/all targeting", async ({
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
  const [third] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "bangalore"));
  if (!ghaziabad || !jaipur || !third) throw new Error("Expected three DEMO campuses.");
  const hq = await signInSuperAdmin(
    page,
    db,
    env.BETTER_AUTH_SECRET!,
    `opps-${testInfo.project.name}`,
  );
  const adminG = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.opp.g.${tag}@staff.mirai.test`,
    name: "DEMO Ghaziabad Editor",
  });
  const adminJ = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.opp.j.${tag}@staff.mirai.test`,
    name: "DEMO Jaipur Editor",
  });
  const adminB = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.opp.b.${tag}@staff.mirai.test`,
    name: "DEMO Bangalore Editor",
  });
  await db.insert(schema.roleAssignment).values([
    {
      userId: adminG.userId,
      role: "campus_admin",
      campusId: ghaziabad.id,
      title: "campus_manager",
    },
    { userId: adminJ.userId, role: "campus_admin", campusId: jaipur.id, title: "campus_manager" },
    { userId: adminB.userId, role: "campus_admin", campusId: third.id, title: "campus_manager" },
  ]);
  let globalId: string | null = null;
  let localId: string | null = null;
  let hqEditId: string | null = null;
  try {
    await page.goto("/hq/opportunities/new");
    await expect(page.getByRole("heading", { name: "New opportunity" })).toBeVisible();
    await page.getByLabel("Title").fill(`DEMO HQ ${tag}`);
    await page.getByLabel("Organiser").fill("DEMO Mirai HQ");
    await page.getByLabel("Description").fill("Synthetic campus-targeted listing.");
    await page.getByLabel("Apply URL (HTTPS)").fill("https://example.test/apply");
    await page.getByRole("group", { name: "Target campuses" }).getByLabel(ghaziabad.name).check();
    await page.getByRole("group", { name: "Target campuses" }).getByLabel(jaipur.name).check();
    await page.getByRole("button", { name: "Save and publish" }).click();
    await expect(page).toHaveURL(/\/hq\/opportunities\/[0-9a-f-]+$/);
    globalId = page.url().split("/").at(-1) ?? null;
    if (!globalId) throw new Error("Missing new HQ opportunity ID.");
    await expect(page.getByText("Created by E2E Super Admin")).toBeVisible();
    const [global] = await db
      .select()
      .from(schema.opportunity)
      .where(eq(schema.opportunity.id, globalId));
    expect(global?.publishStatus).toBe("published");
    expect(global?.targetsAll).toBe(false);
    const targets = await db
      .select()
      .from(schema.opportunityTargetCampus)
      .where(eq(schema.opportunityTargetCampus.opportunityId, globalId));
    expect(new Set(targets.map((item) => item.campusId))).toEqual(
      new Set([ghaziabad.id, jaipur.id]),
    );

    await page.context().clearCookies();
    await signIn(page, adminG);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto("/admin/opportunities");
    await expect(page.getByRole("link", { name: `DEMO HQ ${tag}` })).toBeVisible();
    await page.goto(`/admin/opportunities/${globalId}`);
    await expect(
      page.getByText("This HQ listing is visible here and can be edited only by HQ."),
    ).toBeVisible();
    await page.goto("/admin/opportunities/new");
    await expect(page.getByText("Listings target this campus only.")).toBeVisible();
    await page.getByLabel("Title").fill(`DEMO G ${tag}`);
    await page.getByLabel("Organiser").fill("DEMO Campus Team");
    await page.getByLabel("Description").fill("Synthetic own-campus listing.");
    await page.getByLabel("Apply URL (HTTPS)").fill("https://example.test/apply");
    await page.getByRole("button", { name: "Save and publish" }).click();
    await expect(page).toHaveURL(/\/admin\/opportunities\/[0-9a-f-]+$/);
    localId = page.url().split("/").at(-1) ?? null;
    if (!localId) throw new Error("Missing new campus opportunity ID.");
    const [local] = await db
      .select()
      .from(schema.opportunity)
      .where(eq(schema.opportunity.id, localId));
    expect(local?.ownerCampusId).toBe(ghaziabad.id);
    const localTargets = await db
      .select()
      .from(schema.opportunityTargetCampus)
      .where(eq(schema.opportunityTargetCampus.opportunityId, localId));
    expect(localTargets.map((item) => item.campusId)).toEqual([ghaziabad.id]);
    await db
      .update(schema.opportunity)
      .set({ createdAt: new Date(Date.now() - 61 * 86_400_000) })
      .where(eq(schema.opportunity.id, localId));
    await runOpportunityLifecycle(db);
    await page.goto("/admin/opportunities");
    await expect(page.getByText("Review needed · no deadline after 60 days")).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Export CSV" }).click(),
    ]);
    const csv = await readFile(await download.path(), "utf8");
    expect(csv).toContain(`DEMO G ${tag}`);
    expect(csv).toContain(`DEMO HQ ${tag}`);

    await page.context().clearCookies();
    await signIn(page, adminJ);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto(`/admin/opportunities/${localId}`);
    await expect(page.getByRole("heading", { name: /not found/i })).toBeVisible();
    await page.goto("/admin/opportunities");
    await expect(page.getByRole("link", { name: `DEMO HQ ${tag}` })).toBeVisible();
    await expect(page.getByRole("link", { name: `DEMO G ${tag}` })).toHaveCount(0);

    await page.context().clearCookies();
    await signIn(page, adminB);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto("/admin/opportunities");
    await expect(page.getByRole("link", { name: `DEMO HQ ${tag}` })).toHaveCount(0);

    await page.context().clearCookies();
    hqEditId = (
      await signInSuperAdmin(
        page,
        db,
        env.BETTER_AUTH_SECRET!,
        `opps-edit-${testInfo.project.name}`,
      )
    ).userId;
    await page.goto(`/hq/opportunities/${globalId}`);
    await page.getByLabel("All campuses").check();
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("status")).toContainText("Draft saved.");
    const [all] = await db
      .select()
      .from(schema.opportunity)
      .where(eq(schema.opportunity.id, globalId));
    expect(all?.targetsAll).toBe(true);
    expect(
      (
        await db
          .select()
          .from(schema.opportunityTargetCampus)
          .where(eq(schema.opportunityTargetCampus.opportunityId, globalId))
      ).length,
    ).toBe(0);
    await page.context().clearCookies();
    await signIn(page, adminB);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto("/admin/opportunities");
    await expect(page.getByRole("link", { name: `DEMO HQ ${tag}` })).toBeVisible();
  } finally {
    if (globalId) await db.delete(schema.opportunity).where(eq(schema.opportunity.id, globalId));
    if (localId) await db.delete(schema.opportunity).where(eq(schema.opportunity.id, localId));
    await removeUser(db, adminG.userId);
    await removeUser(db, adminJ.userId);
    await removeUser(db, adminB.userId);
    await removeUser(db, hq.userId);
    if (hqEditId) await removeUser(db, hqEditId);
    await pool.end();
  }
});
