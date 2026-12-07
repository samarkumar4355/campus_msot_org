import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { and, eq, sql } from "drizzle-orm";

import { transactionQueue } from "@campus-msot/core/jobs";
import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, signIn, signInSuperAdmin } from "./support/hq";

test("HQ scoring draft blocks invalid weights and campus admin sees active weights read-only", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const { db, pool, env } = openOwnerDb();
  const hq = await signInSuperAdmin(
    page,
    db,
    env.BETTER_AUTH_SECRET!,
    `readiness-${testInfo.project.name}`,
  );
  const [active] = await db
    .select()
    .from(schema.scoringConfigVersion)
    .where(eq(schema.scoringConfigVersion.status, "active"));
  if (!active) throw new Error("Missing seeded scoring configuration");
  const [campus] = await db.select().from(schema.campus).limit(1);
  if (!campus) throw new Error("Missing DEMO campus");
  const admin = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `readiness-admin-${randomUUID().slice(0, 8)}@staff.mirai.test`,
  });
  await db.insert(schema.roleAssignment).values({
    userId: admin.userId,
    role: "campus_admin",
    campusId: campus.id,
    title: "campus_manager",
  });
  let draftId: string | null = null;
  try {
    await page.goto("/hq/readiness/config");
    await expect(page.getByRole("heading", { name: "Scoring configuration" })).toBeVisible();
    await Promise.all([
      page.waitForEvent("load"),
      page.getByRole("button", { name: "Duplicate as draft" }).click(),
    ]);
    await expect
      .poll(
        async () =>
          (
            await db
              .select()
              .from(schema.scoringConfigVersion)
              .where(eq(schema.scoringConfigVersion.createdBy, hq.userId))
          ).length,
      )
      .toBe(1);
    const [draft] = await db
      .select()
      .from(schema.scoringConfigVersion)
      .where(eq(schema.scoringConfigVersion.createdBy, hq.userId))
      .orderBy(sql`${schema.scoringConfigVersion.version} DESC`)
      .limit(1);
    if (!draft) throw new Error("Draft not created");
    draftId = draft.id;
    await expect(page.getByLabel("Configuration version").locator("option")).toHaveCount(2);
    await page.getByLabel("Configuration version").selectOption(draft.id);
    await expect(page.getByLabel("academics")).toBeEnabled();
    await page.getByLabel("academics").fill("14");
    await expect(page.getByTestId("weight-total")).toHaveText("99");
    await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
    await page.getByLabel("academics").fill("15");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Preview 25 active students" }).click();
    await expect(page.getByText(/Sample: \d+ active students/)).toBeVisible();
    if (testInfo.project.name === "desktop-chromium") {
      await page.getByRole("button", { name: "Preview all active students" }).click();
      await expect(
        page.getByText("Full preview queued. Refresh its result after the worker completes."),
      ).toBeVisible();
      await expect
        .poll(
          async () => {
            const result = await db.execute<{ state: string }>(sql`
          SELECT state FROM pgboss.job WHERE name = 'readiness.preview.all'
            AND data->>'configVersionId' = ${draftId}
          ORDER BY created_on DESC LIMIT 1
        `);
            return result.rows[0]?.state;
          },
          { timeout: 60_000 },
        )
        .toBe("completed");
      await page.getByRole("button", { name: "Refresh full preview result" }).click();
      await expect(page.getByText("Full preview: completed.")).toBeVisible();
    }
    await page.context().clearCookies();
    await signIn(page, admin);
    await expect(page).toHaveURL(/\/admin/);
    await page.goto("/admin/readiness/config");
    await expect(
      page.getByText("Campus administrators can view only the active configuration."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Save draft" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Duplicate as draft" })).toHaveCount(0);
    await expect(page.getByLabel("academics")).toBeDisabled();
  } finally {
    if (draftId) {
      await db.execute(
        sql`DELETE FROM pgboss.job WHERE name = 'readiness.preview.all' AND data->>'configVersionId' = ${draftId}`,
      );
      await db
        .delete(schema.auditLog)
        .where(
          and(eq(schema.auditLog.entityId, draftId), eq(schema.auditLog.actorUserId, hq.userId)),
        );
      await db
        .delete(schema.auditLog)
        .where(
          and(eq(schema.auditLog.entityId, active.id), eq(schema.auditLog.actorUserId, hq.userId)),
        );
      await db
        .delete(schema.scoringConfigVersion)
        .where(eq(schema.scoringConfigVersion.id, draftId));
    }
    await removeUser(db, hq.userId);
    await removeUser(db, admin.userId);
    await pool.end();
  }
});

test("dashboards show Scores updating while a full recompute is queued", async ({
  page,
}, testInfo) => {
  const { db, pool, env } = openOwnerDb();
  const [active] = await db
    .select()
    .from(schema.scoringConfigVersion)
    .where(eq(schema.scoringConfigVersion.status, "active"));
  if (!active) throw new Error("Missing seeded scoring configuration");
  const jobId = await transactionQueue(db).send(
    "readiness.recompute.all",
    { configVersionId: active.id },
    {
      singletonKey: `rdy:e2e:updating:${testInfo.project.name}`,
      startAfter: new Date(Date.now() + 60_000),
    },
  );
  if (!jobId) throw new Error("Unable to queue test recomputation");
  const hq = await signInSuperAdmin(
    page,
    db,
    env.BETTER_AUTH_SECRET!,
    `readiness-updating-${testInfo.project.name}`,
  );
  try {
    await page.goto("/hq");
    await expect(page.getByText("Scores updating…", { exact: true })).toBeVisible();
  } finally {
    await db.execute(
      sql`DELETE FROM pgboss.job WHERE id = ${jobId} AND name = 'readiness.recompute.all'`,
    );
    await removeUser(db, hq.userId);
    await pool.end();
  }
});
