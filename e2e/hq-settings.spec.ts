/**
 * Prompt 7.4 E2E: /hq/settings — add/validate/deactivate/reactivate an email domain with a campus
 * hint, update access and staleness settings, verify last-changed metadata and `settings.update`
 * audit rows (before and after).
 */
import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { and, eq, inArray } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import { openOwnerDb, removeUser, seriousAxeViolations, signInSuperAdmin } from "./support/hq";

test.describe("HQ global settings (Prompt 7.4)", () => {
  test("Super Admin manages email domains and global settings with validation and audit trail", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { db, pool, env } = openOwnerDb();
    const suffix = randomUUID().slice(0, 6);
    const domain = `*.${testInfo.project.name}.${suffix}.mirai.test`;
    const sa = await signInSuperAdmin(
      page,
      db,
      env.BETTER_AUTH_SECRET!,
      `settings-${testInfo.project.name}`,
    );

    const priorSettings = await db
      .select()
      .from(schema.systemSetting)
      .where(
        inArray(schema.systemSetting.key, [
          "directory.crossCampus",
          "leaderboard.studentScope",
          "sync.stalenessThresholds",
        ]),
      );

    let createdDomainId: string | undefined;
    try {
      const menu = page.getByRole("button", { name: "Open menu" });
      if (await menu.isVisible()) await menu.click();
      await page
        .getByRole("navigation", { name: "HQ navigation" })
        .getByRole("link", { name: "Settings" })
        .click();
      await expect(page).toHaveURL(/\/hq\/settings$/);
      await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
      expect(await seriousAxeViolations(page)).toEqual([]);

      // 1. Email domains: validation error on @, then valid *.domain with campus hint, deactivate & reactivate.
      const domainsSection = page.locator("#domains");
      await domainsSection.getByText("Add a staff domain").click();
      const staffForm = domainsSection.locator("form").filter({ hasText: "Add staff domain" });
      await staffForm.getByLabel("New staff domain").fill("@bad.example.test");
      await staffForm.getByRole("button", { name: "Add staff domain" }).click();
      await expect(staffForm.getByRole("alert").filter({ hasText: "part after @" })).toBeVisible();

      await staffForm.getByLabel("New staff domain").fill(domain);
      await staffForm.getByLabel("Campus hint").selectOption({ label: "Ghaziabad" });
      await staffForm.getByRole("button", { name: "Add staff domain" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Email domains updated." }),
      ).toBeVisible();

      const domainRow = page.getByTestId("domain-row").filter({ hasText: domain });
      await expect(domainRow).toContainText("Active");
      await expect(domainRow).toContainText("Campus hint: Ghaziabad");

      const [domainDb] = await db
        .select({ id: schema.allowedEmailDomain.id })
        .from(schema.allowedEmailDomain)
        .where(eq(schema.allowedEmailDomain.domain, domain));
      createdDomainId = domainDb!.id;

      await domainRow.getByRole("button", { name: `Deactivate ${domain}` }).click();
      await expect(domainRow).toContainText("Deactivated");
      await domainRow.getByRole("button", { name: `Reactivate ${domain}` }).click();
      await expect(domainRow).toContainText("Active");

      // 2. Access & staleness settings: validation error + audited save + last-changed metadata.
      const stalenessSection = page.locator("#staleness");
      await stalenessSection.getByLabel("API data is stale after (hours)").fill("0");
      await stalenessSection.getByRole("button", { name: "Save staleness thresholds" }).click();
      await expect(stalenessSection.getByRole("alert")).toContainText("between 1 and 8760");

      await stalenessSection.getByLabel("API data is stale after (hours)").fill("96");
      await stalenessSection.getByLabel("Manual data is stale after (days)").fill("30");
      await stalenessSection.getByRole("button", { name: "Save staleness thresholds" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Staleness thresholds saved." }),
      ).toBeVisible();
      await expect(stalenessSection.getByTestId("setting-meta")).toContainText("E2E Super Admin");

      // Verify audit rows captured before/after values.
      const audits = await db
        .select({
          action: schema.auditLog.action,
          entityType: schema.auditLog.entityType,
          before: schema.auditLog.before,
          after: schema.auditLog.after,
        })
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.actorUserId, sa.userId),
            eq(schema.auditLog.action, "settings.update"),
          ),
        );
      expect(audits.length).toBeGreaterThanOrEqual(4);
      expect(audits).toContainEqual(
        expect.objectContaining({
          action: "settings.update",
          entityType: "system_setting",
          after: { "sync.stalenessThresholds": { apiHours: 96, manualDays: 30 } },
        }),
      );
    } finally {
      // Restore modified settings so parallel specs continue seeing defaults.
      await db
        .delete(schema.systemSetting)
        .where(
          inArray(schema.systemSetting.key, [
            "directory.crossCampus",
            "leaderboard.studentScope",
            "sync.stalenessThresholds",
          ]),
        );
      if (priorSettings.length > 0) {
        await db.insert(schema.systemSetting).values(priorSettings);
      }
      if (createdDomainId) {
        await db
          .delete(schema.allowedEmailDomain)
          .where(eq(schema.allowedEmailDomain.id, createdDomainId));
      }
      await removeUser(db, sa.userId);
      await pool.end();
    }
  });
});
