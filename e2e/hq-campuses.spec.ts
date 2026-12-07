/**
 * Prompt 7.2 E2E: HQ creates a campus, a batch and a section through the UI, with no code change,
 * and the structure exists for Phase 8 to add students to. Also checks the campus selector is a
 * filter only, and the archive precondition panel.
 */
import { randomInt, randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { and, eq, inArray } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  removeCampus,
  removeUser,
  seriousAxeViolations,
  signInSuperAdmin,
} from "./support/hq";

test.describe("HQ campus structure (Prompt 7.2)", () => {
  test("Super Admin creates a campus, batch and section from the UI", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { db, pool, env } = openOwnerDb();
    const suffix = randomUUID().slice(0, 6);
    const slug = `demo-pune-${suffix}`;
    const name = `DEMO Pune ${suffix}`;
    let campusId: string | undefined;
    let sessionLabel: string | undefined;
    const sa = await signInSuperAdmin(page, db, env.BETTER_AUTH_SECRET!, testInfo.project.name);
    try {
      await expect(
        page.getByRole("heading", { level: 1, name: "Global Administration" }),
      ).toBeVisible();
      // On narrow screens the zone nav sits behind the menu button.
      const menu = page.getByRole("button", { name: "Open menu" });
      if (await menu.isVisible()) await menu.click();
      await page
        .getByRole("navigation", { name: "HQ navigation" })
        .getByRole("link", { name: "Campuses" })
        .click();
      await expect(page).toHaveURL(/\/hq\/campuses$/);
      await expect(page.getByRole("heading", { level: 1, name: "Campuses" })).toBeVisible();

      expect(await seriousAxeViolations(page)).toEqual([]);

      // 1. Create the campus.
      const create = page.getByRole("region", { name: "Add a campus" });
      await create.getByLabel("Name").fill(name);
      await create.getByLabel("Slug").fill(slug);
      await create.getByLabel("City").fill("Pune");
      await create.getByLabel("State").fill("Maharashtra");
      await create.getByRole("button", { name: "Create campus" }).click();
      await expect(page).toHaveURL(new RegExp(`/hq/campuses/${slug}\\?saved=created$`));
      await expect(page.getByRole("status").filter({ hasText: "Campus created." })).toBeVisible();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

      // 2. Add a batch.
      await page.getByRole("tab", { name: "Batches" }).click();
      const batches = page.getByRole("tabpanel");
      await batches.getByText("Add a batch").click();
      await batches.getByLabel("Start year").fill("2026");
      await batches.getByLabel("End year").fill("2030");
      await batches.getByRole("button", { name: "Add batch" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Batch saved." })).toBeVisible();
      await expect(page.getByRole("tabpanel").getByTestId("batch-row")).toContainText("2026–2030");

      // 3. Add a section to that batch.
      await page.getByRole("tab", { name: "Sections" }).click();
      const sections = page.getByRole("tabpanel");
      await sections.getByText("Add a section").click();
      await sections.getByLabel("Batch").selectOption({ label: "2026–2030" });
      await sections.getByLabel("Section code").fill("A");
      await sections.getByRole("button", { name: "Add section" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Section saved." })).toBeVisible();
      await expect(page.getByRole("tabpanel").getByTestId("section-row")).toContainText(
        "2026–2030 · Section A",
      );

      // The structure exists in the DB (Phase 8 adds students to it), and every step was audited.
      const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, slug));
      expect(campus).toMatchObject({ name, city: "Pune", status: "active" });
      campusId = campus!.id;
      const [batch] = await db
        .select()
        .from(schema.batch)
        .where(eq(schema.batch.campusId, campusId));
      expect(batch).toMatchObject({ startYear: 2026, endYear: 2030, label: "2026–2030" });
      const [section] = await db
        .select()
        .from(schema.section)
        .where(eq(schema.section.batchId, batch!.id));
      expect(section?.code).toBe("A");
      const audits = await db
        .select({ action: schema.auditLog.action })
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.actorUserId, sa.userId),
            inArray(schema.auditLog.action, ["campus.create", "batch.create", "section.create"]),
          ),
        );
      expect(audits.map((a) => a.action).sort()).toEqual([
        "batch.create",
        "campus.create",
        "section.create",
      ]);

      // 4. Add an academic session from the UI and open its "mark current" review. The proposal is
      //    shown but not applied (confirming is covered by the integration tests: it would change the
      //    shared current session under other tests).
      const year = 2300 + randomInt(0, 699);
      sessionLabel = `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
      await page.getByRole("tab", { name: "Sessions" }).click();
      const sessionsPanel = page.getByRole("tabpanel");
      await sessionsPanel.getByText("Add an academic session").click();
      await sessionsPanel.getByLabel("Label").last().fill(sessionLabel);
      await sessionsPanel.getByLabel("Starts on").last().fill(`${year}-07-01`);
      await sessionsPanel
        .getByLabel("Ends on")
        .last()
        .fill(`${year + 1}-06-30`);
      await sessionsPanel.getByRole("button", { name: "Add session" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Academic session saved." }),
      ).toBeVisible();
      await page.getByRole("link", { name: `Mark ${sessionLabel} current…` }).click();
      const review = page.getByRole("region", {
        name: `Review: make ${sessionLabel} the current session`,
      });
      await expect(review).toBeVisible();
      // The new 2026–2030 batch would be far beyond its length in that year: flagged, unticked.
      const ourRow = review.getByRole("row").filter({ hasText: name });
      await expect(ourRow).toContainText("Beyond the batch length");
      await expect(ourRow.getByRole("checkbox")).not.toBeChecked();
      expect(await seriousAxeViolations(page)).toEqual([]);
      await review.getByRole("link", { name: "Cancel" }).click();
      const [stillNotCurrent] = await db
        .select({ isCurrent: schema.academicSession.isCurrent })
        .from(schema.academicSession)
        .where(eq(schema.academicSession.label, sessionLabel));
      expect(stillNotCurrent?.isCurrent).toBe(false);

      // 5. Campus selector (DS-5): filters the list only.
      await page.goto("/hq/campuses");
      await page.getByLabel("Campus filter").selectOption({ label: name });
      await expect(
        page.getByRole("heading", { level: 2, name: `All campuses · filtered to ${name}` }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Ghaziabad" })).toHaveCount(0);
      await page.getByLabel("Campus filter").selectOption({ label: "All campuses" });
      await expect(page.getByRole("heading", { level: 2, name: "All campuses" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Ghaziabad" }).first()).toBeVisible();

      // 6. A seeded campus with students cannot be archived; the slug is locked.
      await page.goto("/hq/campuses/ghaziabad");
      await expect(page.getByTestId("archive-panel")).toContainText("Archiving is blocked");
      await expect(page.getByLabel("Slug")).toHaveAttribute("readonly", "");
      await page.getByText("Archive this campus…").click();
      await page.getByRole("button", { name: "Archive campus" }).click();
      await expect(
        page.getByRole("alert").filter({ hasText: "cannot be archived yet" }),
      ).toBeVisible();
      const [ghaziabad] = await db
        .select({ status: schema.campus.status })
        .from(schema.campus)
        .where(eq(schema.campus.slug, "ghaziabad"));
      expect(ghaziabad?.status).toBe("active");
    } finally {
      if (campusId) await removeCampus(db, campusId);
      if (sessionLabel) {
        await db
          .delete(schema.academicSession)
          .where(eq(schema.academicSession.label, sessionLabel));
      }
      await removeUser(db, sa.userId);
      await pool.end();
    }
  });
});
