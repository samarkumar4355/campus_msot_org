import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { runOpportunityLifecycle } from "@campus-msot/core/opportunities";
import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, signIn, signInSuperAdmin } from "./support/hq";

test("manual opportunities: campus ownership, isolation and HQ view-only", async ({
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
  let localId: string | null = null;
  let hqEditId: string | null = null;
  try {
    // HQ is view-only: it lists opportunities but cannot post one.
    await page.goto("/hq/opportunities");
    await expect(page.getByRole("link", { name: "New listing" })).toHaveCount(0);

    await page.context().clearCookies();
    await signIn(page, adminG);
    await expect(page).toHaveURL(/\/admin$/);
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

    await page.context().clearCookies();
    await signIn(page, adminJ);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto(`/admin/opportunities/${localId}`);
    await expect(page.getByRole("heading", { name: /not found/i })).toBeVisible();
    await page.goto("/admin/opportunities");
    await expect(page.getByRole("link", { name: `DEMO G ${tag}` })).toHaveCount(0);

    await page.context().clearCookies();
    hqEditId = (
      await signInSuperAdmin(
        page,
        db,
        env.BETTER_AUTH_SECRET!,
        `opps-edit-${testInfo.project.name}`,
      )
    ).userId;
    await page.goto(`/hq/opportunities/${localId}`);
    await expect(page.getByRole("heading", { name: `DEMO G ${tag}` })).toBeVisible();
    await expect(page.getByText("HQ is view-only.", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save draft" })).toHaveCount(0);
  } finally {
    if (localId) await db.delete(schema.opportunity).where(eq(schema.opportunity.id, localId));
    await removeUser(db, adminG.userId);
    await removeUser(db, adminJ.userId);
    await removeUser(db, adminB.userId);
    await removeUser(db, hq.userId);
    if (hqEditId) await removeUser(db, hqEditId);
    await pool.end();
  }
});
