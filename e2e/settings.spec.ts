/**
 * Prompt 6.4 E2E: /app/me/settings session management. Revocation takes effect immediately in a
 * second browser context; "Sign out everywhere"; password change signs out other sessions.
 */
import { randomInt, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

import { expect, test, type Browser, type Page } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { createAuth } from "@campus-msot/core/auth";
import { createLogger } from "@campus-msot/core/log";
import { hashRateLimitKey } from "@campus-msot/core/ratelimit";
import { assertLocalDisposableDatabase, createDb, createPool, schema } from "@campus-msot/db";

if (existsSync(".env")) process.loadEnvFile(".env");

const PASSWORD = "settings-passphrase-2026";
const NEW_PASSWORD = "settings-passphrase-2027";
const FIREFOX_WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";

async function provisionStudent(email: string) {
  const env = loadServerEnv();
  const dbUrl = env.DATABASE_URL_MIGRATOR ?? env.DATABASE_URL;
  if (!dbUrl || !env.BETTER_AUTH_SECRET) {
    throw new Error("DATABASE_URL and BETTER_AUTH_SECRET are required for settings E2E tests");
  }
  assertLocalDisposableDatabase(dbUrl, { allowed: "dev-or-test" });
  const pool = createPool(dbUrl, { max: 2, applicationName: "campus-msot-e2e-settings" });
  const db = createDb(pool);
  const auth = createAuth({
    db,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.APP_BASE_URL,
    nodeEnv: "development",
    logger: createLogger({ name: "e2e-settings", level: "silent" }),
  });

  const [campus] = await db
    .select({ id: schema.campus.id })
    .from(schema.campus)
    .where(eq(schema.campus.slug, "ghaziabad"))
    .limit(1);
  if (!campus) throw new Error("Expected seeded campus 'ghaziabad' (run db:seed:dev).");

  const userId = randomUUID();
  await db.insert(schema.user).values({
    id: userId,
    name: "DEMO Settings Student",
    email,
    emailVerified: true,
    status: "active",
  });
  await db.insert(schema.account).values({
    id: randomUUID(),
    userId,
    accountId: userId,
    providerId: "credential",
    password: await (await auth.$context).password.hash(PASSWORD),
  });
  const studentId = randomUUID();
  await db.insert(schema.student).values({
    id: studentId,
    campusId: campus.id,
    rollNo: `DEMO-SET-${userId.slice(0, 8)}`,
    fullName: "DEMO Settings Student",
    officialEmail: email,
    status: "active",
    userId,
  });

  const clientIp = `198.51.100.${randomInt(1, 254)}`;
  const rlKeys = [
    hashRateLimitKey("login-ip", clientIp, env.BETTER_AUTH_SECRET),
    hashRateLimitKey("login-email", email, env.BETTER_AUTH_SECRET),
    hashRateLimitKey("reauth-user", userId, env.BETTER_AUTH_SECRET),
  ];

  return {
    clientIp,
    async sessionCount() {
      return (await db.select().from(schema.session).where(eq(schema.session.userId, userId)))
        .length;
    },
    async cleanup() {
      try {
        await pool.query(
          "DELETE FROM audit_log WHERE actor_user_id::text = $1 OR entity_id::text = $1",
          [userId],
        );
        await db.delete(schema.student).where(eq(schema.student.id, studentId));
        await db.delete(schema.session).where(eq(schema.session.userId, userId));
        await db.delete(schema.account).where(eq(schema.account.userId, userId));
        await db.delete(schema.user).where(eq(schema.user.id, userId));
        await db.delete(schema.rateLimitBucket).where(inArray(schema.rateLimitBucket.key, rlKeys));
      } finally {
        await pool.end();
      }
    },
  };
}

async function signIn(page: Page, email: string, password: string, clientIp: string) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": clientIp });
  await page.goto("/login");
  await page.getByLabel(/Email/).fill(email);
  await page.getByLabel(/Password/).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  // No profile yet: the member home sends the student to onboarding (Phase 10 gate).
  await expect(page).toHaveURL(/\/app\/onboarding$/);
}

async function secondDevice(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({
    ...(baseURL ? { baseURL } : {}),
    userAgent: FIREFOX_WINDOWS_UA,
  });
  return { context, page: await context.newPage() };
}

async function expectSignedOut(page: Page) {
  await page.goto("/app/me/settings");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fme%2Fsettings$/);
}

test.describe("session management (Prompt 6.4)", () => {
  test.describe.configure({ timeout: 90_000 });

  test("anonymous visitors are sent to login", async ({ page }) => {
    await expectSignedOut(page);
  });

  test("revoking another device takes effect immediately; sign out everywhere ends all sessions", async ({
    page,
    browser,
  }, testInfo) => {
    const email = `demo.settings.${testInfo.project.name}.${randomUUID().slice(0, 8)}@students.mirai.test`;
    const fixture = await provisionStudent(email);
    const other = await secondDevice(browser, testInfo.project.use.baseURL);
    try {
      await signIn(page, email, PASSWORD, fixture.clientIp);
      await signIn(other.page, email, PASSWORD, fixture.clientIp);

      // Member home links to Settings; the list shows both devices and marks this one.
      await page
        .getByRole("link", { name: /^Settings/ })
        .first()
        .click();
      await expect(page).toHaveURL(/\/app\/me\/settings$/);
      const rows = page.getByTestId("session-row");
      await expect(rows).toHaveCount(2);
      await expect(page.getByText("This device")).toHaveCount(1);
      const otherRow = rows.filter({ hasText: "Firefox on Windows" });
      await expect(otherRow).toHaveCount(1);

      // Revoke the other device: its very next request is signed out.
      await otherRow.getByRole("button", { name: /Sign out Firefox on Windows/ }).click();
      await expect(page).toHaveURL(/\/app\/me\/settings\?revoked=1$/);
      await expect(
        page.getByRole("status").filter({ hasText: "That session has been signed out" }),
      ).toContainText("That session has been signed out");
      await expect(page.getByTestId("session-row")).toHaveCount(1);
      await expectSignedOut(other.page);

      // Sign in again on the second device, then "Sign out everywhere" ends both.
      await signIn(other.page, email, PASSWORD, fixture.clientIp);
      await page.goto("/app/me/settings");
      await expect(page.getByTestId("session-row")).toHaveCount(2);
      await page.getByRole("button", { name: "Sign out everywhere" }).click();
      await expect(page).toHaveURL(/\/login\?loggedOut=1$/);
      await expectSignedOut(other.page);
      await expectSignedOut(page);
      expect(await fixture.sessionCount()).toBe(0);
    } finally {
      await other.context.close();
      await fixture.cleanup();
    }
  });

  test("changing the password signs out other sessions and keeps this device", async ({
    page,
    browser,
  }, testInfo) => {
    const email = `demo.password.${testInfo.project.name}.${randomUUID().slice(0, 8)}@students.mirai.test`;
    const fixture = await provisionStudent(email);
    const other = await secondDevice(browser, testInfo.project.use.baseURL);
    try {
      await signIn(page, email, PASSWORD, fixture.clientIp);
      await signIn(other.page, email, PASSWORD, fixture.clientIp);

      await page.goto("/app/me/settings");
      await page.getByLabel(/^Current password/).fill("not-my-password-1");
      await page.getByLabel(/^New password/).fill(NEW_PASSWORD);
      await page.getByLabel(/^Confirm new password/).fill(NEW_PASSWORD);
      await page.getByRole("button", { name: "Change password" }).click();
      await expect(
        page.getByRole("alert").filter({ hasText: "current password is incorrect" }),
      ).toBeVisible();

      await page.getByLabel(/^Current password/).fill(PASSWORD);
      await page.getByLabel(/^New password/).fill(NEW_PASSWORD);
      await page.getByLabel(/^Confirm new password/).fill(NEW_PASSWORD);
      await page.getByRole("button", { name: "Change password" }).click();
      await expect(page).toHaveURL(/\/app\/me\/settings\?passwordChanged=1$/);
      await expect(page.getByTestId("session-row")).toHaveCount(1);
      await expectSignedOut(other.page);

      // The new password works on the other device.
      await signIn(other.page, email, NEW_PASSWORD, fixture.clientIp);
    } finally {
      await other.context.close();
      await fixture.cleanup();
    }
  });
});
