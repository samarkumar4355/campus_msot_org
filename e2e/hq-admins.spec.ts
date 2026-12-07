/**
 * Prompt 7.3 E2E: assign a student President → their /admin works; revoke → /admin denied while
 * /app still works (AC-ROLE-04). Staff invite → Mailpit link → accept → /admin.
 */
import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { and, eq, inArray } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  signInSuperAdmin,
  waitForMailText,
} from "./support/hq";

test.describe("HQ admin management (Prompt 7.3)", () => {
  test("assign a President, who gets /admin; revoke keeps student onboarding access but ends /admin", async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { db, pool, env } = openOwnerDb();
    const secret = env.BETTER_AUTH_SECRET!;
    const suffix = randomUUID().slice(0, 6);
    const [ghaziabad] = await db
      .select({ id: schema.campus.id, name: schema.campus.name })
      .from(schema.campus)
      .where(eq(schema.campus.slug, "ghaziabad"));
    if (!ghaziabad) throw new Error("Expected seeded campus 'ghaziabad' (run db:seed:dev).");

    // A DEMO student of Ghaziabad with an activated account.
    const pres = await provisionUser(db, secret, {
      email: `demo.pres.${testInfo.project.name}.${suffix}@students.mirai.test`,
      name: `DEMO President ${suffix}`,
    });
    const [student] = await db
      .insert(schema.student)
      .values({
        campusId: ghaziabad.id,
        rollNo: `DEMO-PRES-${suffix.toUpperCase()}`,
        fullName: `DEMO President ${suffix}`,
        officialEmail: pres.email,
        status: "active",
        userId: pres.userId,
        activatedAt: new Date(),
      })
      .returning();

    const sa = await signInSuperAdmin(page, db, secret, `pres-${testInfo.project.name}`);
    const presContext = await browser.newContext();
    const presPage = await presContext.newPage();
    try {
      // HQ: search Ghaziabad's students and assign the President.
      await page.goto("/hq/admins");
      await expect(page.getByRole("heading", { level: 1, name: "Campus admins" })).toBeVisible();
      expect(await seriousAxeViolations(page)).toEqual([]);
      const assign = page.getByRole("region", { name: "Assign a student (President or VP)" });
      await assign.getByLabel("Campus").selectOption({ label: ghaziabad.name });
      await assign.getByLabel("Search active students").fill(suffix);
      await assign.getByRole("button", { name: "Search" }).click();
      const result = page
        .getByTestId("student-result")
        .filter({ hasText: `DEMO President ${suffix}` });
      await expect(result).toBeVisible();
      await result.getByLabel(`Title for DEMO President ${suffix}`).selectOption("president");
      await result.getByRole("button", { name: `Assign DEMO President ${suffix}` }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Campus admin assigned." }),
      ).toBeVisible();
      const grantRow = page.getByTestId("grant-row").filter({ hasText: pres.email });
      await expect(grantRow).toContainText("President");
      await expect(grantRow).toContainText("Active");

      // The President signs in: zone home is /admin (scope fixed to Ghaziabad), and /app still works.
      await signIn(presPage, pres);
      await expect(presPage).toHaveURL(/\/admin$/);
      await expect(presPage.getByRole("heading", { level: 1, name: ghaziabad.name })).toBeVisible();
      await presPage.goto("/app");
      await expect(presPage).toHaveURL(/\/app\/onboarding$/);
      await expect(
        presPage.getByRole("heading", { level: 1, name: "Complete your profile" }),
      ).toBeVisible();

      // HQ revokes (reason required).
      await page.reload();
      const row = page.getByTestId("grant-row").filter({ hasText: pres.email });
      await row.getByText(`Revoke DEMO President ${suffix}…`).click();
      await row.getByRole("button", { name: "Revoke grant" }).click();
      await expect(row.getByRole("alert")).toContainText("Give a reason");
      await row.getByLabel(`Reason for revoking DEMO President ${suffix}`).fill("DEMO: term ended");
      await row.getByRole("button", { name: "Revoke grant" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Grant revoked." })).toBeVisible();
      await expect(page.getByTestId("grant-row").filter({ hasText: pres.email })).toHaveCount(0);

      // Same session, next request: /admin is denied, /app still works (AC-ROLE-04).
      await presPage.goto("/admin");
      await expect(
        presPage.getByRole("heading", { level: 2, name: "You don't have access to this" }),
      ).toBeVisible();
      await presPage.goto("/app");
      await expect(presPage).toHaveURL(/\/app\/onboarding$/);
      await expect(
        presPage.getByRole("heading", { level: 1, name: "Complete your profile" }),
      ).toBeVisible();

      // History shows the revocation; both changes were audited.
      await page.goto("/hq/admins?history=1");
      await expect(
        page.getByTestId("history-row").filter({ hasText: `DEMO President ${suffix}` }),
      ).toContainText("DEMO: term ended");
      const audits = await db
        .select({ action: schema.auditLog.action })
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.actorUserId, sa.userId),
            inArray(schema.auditLog.action, ["role.assign", "role.revoke"]),
          ),
        );
      expect(audits.map((a) => a.action).sort()).toEqual(["role.assign", "role.revoke"]);
      const [u] = await db
        .select({ status: schema.user.status })
        .from(schema.user)
        .where(eq(schema.user.id, pres.userId));
      expect(u?.status).toBe("active");
    } finally {
      await presContext.close().catch(() => undefined);
      await db.delete(schema.student).where(eq(schema.student.id, student!.id));
      await removeUser(db, pres.userId);
      await removeUser(db, sa.userId);
      await pool.end();
    }
  });

  test("staff invite through Mailpit: accept, set a password, land in /admin", async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { db, pool, env } = openOwnerDb();
    const suffix = randomUUID().slice(0, 6);
    const email = `demo.manager.${testInfo.project.name}.${suffix}@staff.mirai.test`;
    const sa = await signInSuperAdmin(
      page,
      db,
      env.BETTER_AUTH_SECRET!,
      `staff-${testInfo.project.name}`,
    );
    const staffContext = await browser.newContext();
    const staffPage = await staffContext.newPage();
    let staffUserId: string | undefined;
    try {
      await page.goto("/hq/admins");
      const invite = page.getByRole("region", {
        name: "Invite staff (Campus Manager or Faculty Coordinator)",
      });
      await invite.getByLabel("Campus").selectOption({ label: "Ghaziabad" });
      await invite.getByLabel("Title").selectOption("campus_manager");
      await invite.getByLabel("Name").fill(`DEMO Manager ${suffix}`);
      await invite.getByLabel("Email").fill(email);
      await invite.getByRole("button", { name: "Send invitation" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Invitation sent." })).toBeVisible();
      await expect(page.getByTestId("grant-row").filter({ hasText: email })).toContainText(
        "Invite pending",
      );

      const [created] = await db.select().from(schema.user).where(eq(schema.user.email, email));
      staffUserId = created!.id;
      expect(created?.status).toBe("disabled");

      // The single-use link from Mailpit.
      const text = await waitForMailText(email, "invited to Campus MSOT");
      const link = /https?:\/\/\S+\/staff\/accept\?token=\S+/.exec(text)?.[0];
      expect(link).toBeTruthy();
      const url = new URL(link!);
      await staffPage.setExtraHTTPHeaders({
        "x-forwarded-for": `198.51.100.${10 + (suffix.charCodeAt(0) % 200)}`,
      });
      await staffPage.goto(`${url.pathname}${url.search}`);
      await expect(
        staffPage.getByRole("heading", { level: 1, name: "Accept your invitation" }),
      ).toBeVisible();
      await expect(staffPage.getByText("Ghaziabad")).toBeVisible();
      expect(await seriousAxeViolations(staffPage)).toEqual([]);
      await staffPage.getByLabel(/^Password/).fill("demo-staff-pass-2026");
      await staffPage.getByLabel("Confirm password").fill("demo-staff-pass-2026");
      await staffPage.getByRole("button", { name: "Accept and continue" }).click();
      await expect(staffPage).toHaveURL(/\/admin$/);
      await expect(staffPage.getByRole("heading", { level: 1, name: "Ghaziabad" })).toBeVisible();

      // The link is single use.
      const reuse = await browser.newContext();
      const reusePage = await reuse.newPage();
      await reusePage.goto(`${url.pathname}${url.search}`);
      await expect(
        reusePage.getByRole("alert").filter({ hasText: "already been used" }),
      ).toBeVisible();
      await reuse.close();

      const [accepted] = await db.select().from(schema.user).where(eq(schema.user.id, staffUserId));
      expect(accepted).toMatchObject({ status: "active", emailVerified: true });
      await page.reload();
      await expect(page.getByTestId("grant-row").filter({ hasText: email })).toContainText(
        "Active",
      );
      const audits = await db
        .select({ action: schema.auditLog.action })
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, staffUserId));
      expect(audits.map((a) => a.action)).toContain("role.invite_accepted");
    } finally {
      await staffContext.close().catch(() => undefined);
      if (staffUserId) await removeUser(db, staffUserId);
      await removeUser(db, sa.userId);
      await pool.end();
    }
  });
});
