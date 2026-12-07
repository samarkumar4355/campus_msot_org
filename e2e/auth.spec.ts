import { execFile } from "node:child_process";
import { createHmac, randomInt, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { promisify } from "node:util";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { eq, inArray, or } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { createAuth } from "@campus-msot/core/auth";
import { createLogger } from "@campus-msot/core/log";
import { hashRateLimitKey } from "@campus-msot/core/ratelimit";
import { assertLocalDisposableDatabase, createDb, createPool, schema } from "@campus-msot/db";

const execFileAsync = promisify(execFile);

if (existsSync(".env")) process.loadEnvFile(".env");

const MAILPIT_PORT = process.env.MAILPIT_UI_PORT ?? "8025";
const MAILPIT_BASE = `http://127.0.0.1:${MAILPIT_PORT}`;
const INITIAL_PASSWORD = "correct-horse-battery-1";
const NEW_PASSWORD = "updated-passphrase-2026";

interface MailpitSearchSummary {
  ID: string;
  Subject: string;
  To?: Array<{ Address: string; Name: string }>;
}

interface MailpitSearchResponse {
  messages: MailpitSearchSummary[];
}

interface MailpitMessage {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
  To: Array<{ Address: string; Name: string }>;
}

async function waitForMailpitMessage(
  toEmail: string,
  subjectMatch: string,
  timeoutMs = 15_000,
): Promise<MailpitMessage> {
  const deadline = Date.now() + timeoutMs;
  const searchUrl = `${MAILPIT_BASE}/api/v1/search?query=${encodeURIComponent(`to:${toEmail}`)}`;

  while (Date.now() < deadline) {
    const res = await fetch(searchUrl);
    if (res.ok) {
      const data = (await res.json()) as MailpitSearchResponse;
      const match = data.messages.find((m) => m.Subject.includes(subjectMatch));
      if (match) {
        const msgRes = await fetch(
          `${MAILPIT_BASE}/api/v1/message/${encodeURIComponent(match.ID)}`,
        );
        if (msgRes.ok) {
          return (await msgRes.json()) as MailpitMessage;
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for Mailpit message "${subjectMatch}" to ${toEmail}`);
}

async function deleteMailpitMessagesForRecipient(toEmail: string): Promise<void> {
  const searchUrl = `${MAILPIT_BASE}/api/v1/search?query=${encodeURIComponent(`to:${toEmail}`)}`;
  const res = await fetch(searchUrl).catch(() => null);
  if (!res?.ok) return;
  const data = (await res.json()) as MailpitSearchResponse;
  const ids = data.messages.map((m) => m.ID);
  if (ids.length === 0) return;
  await fetch(`${MAILPIT_BASE}/api/v1/messages`, {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ IDs: ids }),
  }).catch(() => undefined);
}

function openLocalDevDb(options: { owner?: boolean } = {}) {
  const env = loadServerEnv();
  const dbUrl = options.owner ? (env.DATABASE_URL_MIGRATOR ?? env.DATABASE_URL) : env.DATABASE_URL;
  if (!dbUrl) throw new Error("DATABASE_URL is required for auth E2E tests");
  if (!env.BETTER_AUTH_SECRET) {
    throw new Error("BETTER_AUTH_SECRET is required for auth E2E tests");
  }
  assertLocalDisposableDatabase(dbUrl, { allowed: "dev-or-test" });
  const pool = createPool(dbUrl, { max: 2, applicationName: "campus-msot-e2e" });
  const db = createDb(pool);
  return { db, pool, secret: env.BETTER_AUTH_SECRET };
}

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function decodeBase32(input: string): Buffer {
  const cleaned = input.trim().toUpperCase().replaceAll(/=+$/g, "").replaceAll(/\s+/g, "");
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of cleaned) {
    const value = BASE32_ALPHABET.indexOf(ch);
    if (value < 0) throw new Error(`Invalid base32 character in TOTP secret: ${ch}`);
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

function generateTotpCode(base32Secret: string, nowMs = Date.now()): string {
  const key = decodeBase32(base32Secret);
  const counter = BigInt(Math.floor(nowMs / 30_000));
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter);
  const hmac = createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

async function freshTotpCode(base32Secret: string): Promise<string> {
  const remainingMs = 30_000 - (Date.now() % 30_000);
  if (remainingMs < 2_000) {
    await new Promise((resolve) => setTimeout(resolve, remainingMs + 50));
  }
  return generateTotpCode(base32Secret);
}

async function expectNoOverflowAndAxeClean(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, label).toBeLessThanOrEqual(0);
  expect(await seriousAxeViolations(page), label).toEqual([]);
}

async function provisionTestUser(email: string, password: string) {
  const { db, pool, secret } = openLocalDevDb();
  const auth = createAuth({
    db,
    secret,
    baseURL: "http://localhost:3100",
    nodeEnv: "development",
    logger: createLogger({ name: "e2e-auth-setup", level: "silent" }),
  });

  const ctx = await auth.$context;
  const [user] = await db
    .insert(schema.user)
    .values({
      name: "E2E Auth Student",
      email,
      emailVerified: true,
      status: "active",
    })
    .returning();
  if (!user) throw new Error("failed to create test user");

  await db.insert(schema.account).values({
    userId: user.id,
    accountId: user.id,
    providerId: "credential",
    password: await ctx.password.hash(password),
  });

  // Clear local IP bucket before the test so repeated local `pnpm e2e` runs stay under 30/15m.
  const clientIp = `198.51.100.${randomInt(1, 254)}`;
  const keys = [
    hashRateLimitKey("login-ip", clientIp, secret),
    hashRateLimitKey("login-email", email.toLowerCase(), secret),
    hashRateLimitKey("reset-email", email.toLowerCase(), secret),
  ];
  await db.delete(schema.rateLimitBucket).where(inArray(schema.rateLimitBucket.key, keys));

  return {
    userId: user.id,
    email: user.email,
    clientIp,
    async cleanup() {
      try {
        await db.delete(schema.verification).where(eq(schema.verification.value, user.id));
        await db.delete(schema.session).where(eq(schema.session.userId, user.id));
        await db.delete(schema.account).where(eq(schema.account.userId, user.id));
        await db.delete(schema.user).where(eq(schema.user.id, user.id));
        await db.delete(schema.rateLimitBucket).where(inArray(schema.rateLimitBucket.key, keys));
      } finally {
        await pool.end();
        await deleteMailpitMessagesForRecipient(email);
      }
    },
  };
}

async function seriousAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.help} → ${v.nodes
          .map((n) => n.target.join(" "))
          .slice(0, 5)
          .join(", ")}`,
    );
}

test.describe("authentication flows", () => {
  test("login failure shows generic error, login success honours safe next, and logout clears session", async ({
    page,
  }, testInfo) => {
    const email = `e2e-login-${testInfo.project.name}-${randomUUID().slice(0, 8)}@students.mirai.test`;
    const fixture = await provisionTestUser(email, INITIAL_PASSWORD);

    try {
      await page.setExtraHTTPHeaders({ "x-forwarded-for": fixture.clientIp });
      await page.goto("/login?next=%2Fforgot-password");
      await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();

      // Wrong password -> generic error, stays on /login.
      await page.getByLabel(/Email/).fill(email);
      await page.getByLabel(/Password/).fill("wrong-password-attempt");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByLabel(/Password/)).toHaveValue("");
      await expect(
        page.getByRole("alert").filter({ hasText: "Invalid email or password" }),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/login/);

      // Unknown email -> identical generic error.
      await page.getByLabel(/Email/).fill("nobody@students.mirai.test");
      await page.getByLabel(/Password/).fill(INITIAL_PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByLabel(/Password/)).toHaveValue("");
      await expect(
        page.getByRole("alert").filter({ hasText: "Invalid email or password" }),
      ).toBeVisible();

      // Correct credentials -> redirects to safe relative `next` path (/forgot-password).
      await page.getByLabel(/Email/).fill(email);
      await page.getByLabel(/Password/).fill(INITIAL_PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/forgot-password$/);

      const cookies = await page.context().cookies();
      const sessionCookie = cookies.find((c) => c.name === "msot.session_token");
      expect(sessionCookie).toBeDefined();
      expect(sessionCookie?.httpOnly).toBe(true);
      expect(sessionCookie?.sameSite).toBe("Lax");

      // Home page recognises active session and offers Sign out.
      await page.goto("/");
      await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page).toHaveURL(/\/login\?loggedOut=1$/);
      await expect(page.getByText("You have been signed out.")).toBeVisible();

      // Returning home confirms session is gone.
      await page.goto("/");
      await expect(page.getByRole("link", { name: "Student Sign In" })).toBeVisible();
      await expect(page.getByText(`Signed in as ${email}`)).toHaveCount(0);
    } finally {
      await fixture.cleanup();
    }
  });

  test("unsafe next redirect falls back to the same-origin zone home", async ({
    page,
  }, testInfo) => {
    const email = `e2e-next-${testInfo.project.name}-${randomUUID().slice(0, 8)}@students.mirai.test`;
    const fixture = await provisionTestUser(email, INITIAL_PASSWORD);

    try {
      await page.setExtraHTTPHeaders({ "x-forwarded-for": fixture.clientIp });
      await page.goto("/login?next=https%3A%2F%2Fevil.example%2Fphish");
      await page.getByLabel(/Email/).fill(email);
      await page.getByLabel(/Password/).fill(INITIAL_PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();

      // The external target is discarded; a user without grants lands on the member zone.
      await expect(page).toHaveURL(/^http:\/\/localhost:\d+\/app$/);
      expect(new URL(page.url()).hostname).not.toContain("evil.example");
    } finally {
      await fixture.cleanup();
    }
  });

  test("password reset via Mailpit invalidates other sessions, sends notification, and is single-use", async ({
    browser,
    page,
  }, testInfo) => {
    const email = `e2e-reset-${testInfo.project.name}-${randomUUID().slice(0, 8)}@students.mirai.test`;
    const fixture = await provisionTestUser(email, INITIAL_PASSWORD);
    const otherContext = await browser.newContext({
      ...(testInfo.project.use.baseURL ? { baseURL: testInfo.project.use.baseURL } : {}),
      extraHTTPHeaders: { "x-forwarded-for": fixture.clientIp },
    });
    const otherPage = await otherContext.newPage();

    try {
      await page.setExtraHTTPHeaders({ "x-forwarded-for": fixture.clientIp });
      // Sign in on a second browser context first to represent an existing session elsewhere.
      // `next=/about` keeps the session on a public page; `/` then shows "Signed in as".
      await otherPage.goto("/login?next=%2Fabout");
      await otherPage.getByLabel(/Email/).fill(email);
      await otherPage.getByLabel(/Password/).fill(INITIAL_PASSWORD);
      await otherPage.getByRole("button", { name: "Sign in" }).click();
      await expect(otherPage).toHaveURL(/\/about$/);
      await otherPage.goto("/");
      await expect(otherPage.getByText(`Signed in as ${email}`)).toBeVisible();

      // Request password reset from an unauthenticated context.
      await page.goto("/forgot-password");
      await expect(page.getByRole("heading", { level: 1, name: "Forgot password" })).toBeVisible();
      await page.getByLabel(/Email/).fill(email);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByRole("status")).toContainText(
        "If an account exists for that email address",
      );

      // Read reset email from Mailpit REST API.
      const resetMail = await waitForMailpitMessage(email, "Reset your Campus MSOT password");
      expect(resetMail.Text).toContain("/reset-password?token=");
      expect(resetMail.HTML).toContain("/reset-password?token=");
      const match = resetMail.Text.match(/https?:\/\/[^\s]+\/reset-password\?token=[^\s]+/);
      expect(match?.[0]).toBeTruthy();
      const resetLink = new URL(match![0]);

      // Navigate to /reset-password?token=... on the current test origin.
      await page.goto(`${resetLink.pathname}${resetLink.search}`);
      await expect(page.getByRole("heading", { level: 1, name: "Reset password" })).toBeVisible();

      await page.getByLabel(/^New password/).fill(NEW_PASSWORD);
      await page.getByLabel(/^Confirm new password/).fill(NEW_PASSWORD);
      await page.getByRole("button", { name: "Reset password" }).click();

      await expect(page).toHaveURL(/\/login\?reset=1$/);
      await expect(page.getByRole("status")).toContainText("Your password has been reset");

      // Other browser session is immediately invalid.
      await otherPage.reload();
      await expect(otherPage.getByRole("link", { name: "Student Sign In" })).toBeVisible();
      await expect(otherPage.getByText(`Signed in as ${email}`)).toHaveCount(0);

      // Notification email arrived in Mailpit.
      const notifyMail = await waitForMailpitMessage(
        email,
        "Your Campus MSOT password was changed",
      );
      expect(notifyMail.Text).toContain("All active sessions have been signed out");
      expect(notifyMail.HTML).toContain("All active sessions have been signed out");

      // Token is single-use: revisiting it cannot reset the password again.
      await page.goto(`${resetLink.pathname}${resetLink.search}`);
      await page.getByLabel(/^New password/).fill("another-new-password-999");
      await page.getByLabel(/^Confirm new password/).fill("another-new-password-999");
      await page.getByRole("button", { name: "Reset password" }).click();
      await expect(
        page.getByRole("alert").filter({ hasText: "invalid or has expired" }),
      ).toBeVisible();

      // Old password fails; new password signs in.
      await page.goto("/login?next=%2Fabout");
      await page.getByLabel(/Email/).fill(email);
      await page.getByLabel(/Password/).fill(INITIAL_PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(
        page.getByRole("alert").filter({ hasText: "Invalid email or password" }),
      ).toBeVisible();

      await page.getByLabel(/Password/).fill(NEW_PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/about$/);
      await page.goto("/");
      await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
    } finally {
      await otherContext.close();
      await fixture.cleanup();
    }
  });

  test("CLI bootstrap -> set password -> forced TOTP setup -> login with TOTP -> re-auth", async ({
    page,
  }, testInfo) => {
    const email = `e2e-super-${testInfo.project.name}-${randomUUID().slice(0, 8)}@admin.mirai.test`;
    const clientIp = `198.51.100.${randomInt(1, 254)}`;
    const { db, pool, secret } = openLocalDevDb({ owner: true });
    let userId: string | undefined;

    const bucketKeys = [
      hashRateLimitKey("login-ip", clientIp, secret),
      hashRateLimitKey("login-email", email.toLowerCase(), secret),
    ];
    await db.delete(schema.rateLimitBucket).where(inArray(schema.rateLimitBucket.key, bucketKeys));

    try {
      await page.setExtraHTTPHeaders({ "x-forwarded-for": clientIp });
      const { stdout } = await execFileAsync("pnpm", [
        "bootstrap:super-admin",
        "--email",
        email,
        "--name",
        "E2E Super Admin",
      ]);
      const match = stdout.match(/https?:\/\/[^\s]+\/set-password\?token=[^\s]+/);
      expect(match?.[0]).toBeTruthy();
      const setPasswordUrl = new URL(match![0]);

      const [userRow] = await db.select().from(schema.user).where(eq(schema.user.email, email));
      expect(userRow).toBeDefined();
      userId = userRow!.id;

      const [grantRow] = await db
        .select()
        .from(schema.roleAssignment)
        .where(eq(schema.roleAssignment.userId, userId));
      expect(grantRow?.role).toBe("super_admin");
      expect(grantRow?.revokedAt).toBeNull();

      // 1. Set password using the one-time bootstrap link.
      await page.goto(`${setPasswordUrl.pathname}${setPasswordUrl.search}`);
      await expect(
        page.getByRole("heading", { level: 1, name: "Set your password" }),
      ).toBeVisible();
      await expectNoOverflowAndAxeClean(page, "/set-password (valid)");

      await page.getByLabel(/^New password/).fill(INITIAL_PASSWORD);
      await page.getByLabel(/^Confirm password/).fill(INITIAL_PASSWORD);
      await page.getByRole("button", { name: "Set password" }).click();
      await expect(page).toHaveURL(/\/login\?passwordSet=1$/);
      await expect(page.getByRole("status")).toContainText("Your password has been set");

      // Single-use check: revisiting the set-password URL fails cleanly.
      await page.goto(`${setPasswordUrl.pathname}${setPasswordUrl.search}`);
      await expect(
        page.getByRole("alert").filter({ hasText: "invalid, expired, or has already been used" }),
      ).toBeVisible();

      // 2. First login must force Super Admin onto /mfa/setup.
      await page.goto("/login");
      await page.getByLabel(/Email/).fill(email);
      await page.getByLabel(/Password/).fill(INITIAL_PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/mfa\/setup$/);
      await expect(
        page.getByRole("status").filter({ hasText: "Super Admin accounts must enrol" }),
      ).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
      await expectNoOverflowAndAxeClean(page, "/mfa/setup (step 1)");

      // Non-MFA routes remain locked until TOTP enrolment finishes.
      await page.goto("/");
      await expect(page).toHaveURL(/\/mfa\/setup$/);
      await page.goto("/forgot-password");
      await expect(page).toHaveURL(/\/mfa\/setup$/);

      // 3. Complete TOTP enrolment: password check -> QR + manual secret -> verify 6-digit code.
      await page.getByLabel(/Current password/).fill(INITIAL_PASSWORD);
      await page.getByRole("button", { name: "Continue to authenticator setup" }).click();

      const qrSvg = page.getByRole("img", { name: "Authenticator setup QR code" });
      await expect(qrSvg).toBeVisible();
      const manualSecret =
        (await page.getByTestId("totp-manual-secret").textContent())?.trim() ?? "";
      expect(manualSecret.length).toBeGreaterThanOrEqual(16);
      await expect(page.getByTestId("mfa-backup-codes").locator("li")).not.toHaveCount(0);
      await expectNoOverflowAndAxeClean(page, "/mfa/setup (step 2)");

      // Wrong 6-digit code keeps setup key visible and stays on /mfa/setup.
      const validCode1 = await freshTotpCode(manualSecret);
      const wrongCode = validCode1 === "000000" ? "111111" : "000000";
      await page.getByLabel(/6-digit authenticator code/).fill(wrongCode);
      await page.getByRole("button", { name: "Verify and activate authenticator" }).click();
      await expect(page.getByLabel(/6-digit authenticator code/)).toHaveValue("");
      await expect(page.getByRole("alert").filter({ hasText: "invalid or expired" })).toBeVisible();
      await expect(qrSvg).toBeVisible();

      const validCode2 = await freshTotpCode(manualSecret);
      await page.getByLabel(/6-digit authenticator code/).fill(validCode2);
      await page.getByRole("button", { name: "Verify and activate authenticator" }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

      // Verify audit trail captured bootstrap role.assign + auth.password_set + auth.mfa_enrolled.
      const auditRows = await db
        .select({ action: schema.auditLog.action, actorRoles: schema.auditLog.actorRoles })
        .from(schema.auditLog)
        .where(
          or(eq(schema.auditLog.entityId, grantRow!.id), eq(schema.auditLog.entityId, userId)),
        );
      expect(auditRows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ action: "role.assign", actorRoles: ["system:bootstrap"] }),
          expect.objectContaining({ action: "auth.password_set" }),
          expect.objectContaining({ action: "auth.mfa_enrolled" }),
        ]),
      );

      // 4. Logout, then log back in: must pass /mfa/verify with TOTP and preserve `next`.
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page).toHaveURL(/\/login\?loggedOut=1$/);

      await page.goto("/login?next=%2Fforgot-password");
      await page.getByLabel(/Email/).fill(email);
      await page.getByLabel(/Password/).fill(INITIAL_PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/mfa\/verify\?next=%2Fforgot-password$/);
      await expectNoOverflowAndAxeClean(page, "/mfa/verify (challenge)");

      const validCode3 = await freshTotpCode(manualSecret);
      await page
        .getByLabel(/6-digit authenticator code/)
        .fill(validCode3 === "000000" ? "111111" : "000000");
      await page.getByRole("button", { name: "Verify and sign in" }).click();
      await expect(page.getByLabel(/6-digit authenticator code/)).toHaveValue("");
      await expect(page.getByRole("alert").filter({ hasText: "invalid or expired" })).toBeVisible();

      const validCode4 = await freshTotpCode(manualSecret);
      await page.getByLabel(/6-digit authenticator code/).fill(validCode4);
      await page.getByRole("button", { name: "Verify and sign in" }).click();
      await expect(page).toHaveURL(/\/forgot-password$/);

      // 5. Fresh re-authentication via /reauth?next= (TOTP and password).
      await page.goto("/reauth?next=%2Fforgot-password");
      await expect(
        page.getByRole("heading", { level: 1, name: "Confirm your identity" }),
      ).toBeVisible();
      await expectNoOverflowAndAxeClean(page, "/reauth");

      await page.getByLabel("Authenticator code (6 digits)").check();
      const validCode5 = await freshTotpCode(manualSecret);
      await page.getByLabel(/6-digit authenticator code/).fill(validCode5);
      await page.getByRole("button", { name: "Confirm identity" }).click();
      await expect(page).toHaveURL(/\/forgot-password$/);

      const [reauthRow] = await db
        .select({ reauthAt: schema.session.reauthAt })
        .from(schema.session)
        .where(eq(schema.session.userId, userId));
      expect(reauthRow?.reauthAt).toBeInstanceOf(Date);

      await page.goto("/reauth?next=%2F");
      await page.getByLabel(/^Password/).fill(INITIAL_PASSWORD);
      await page.getByRole("button", { name: "Confirm identity" }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

      // 6. Login without `next` lands on the Super Admin zone home (/hq) after TOTP.
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page).toHaveURL(/\/login\?loggedOut=1$/);
      await page.getByLabel(/Email/).fill(email);
      await page.getByLabel(/Password/).fill(INITIAL_PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/mfa\/verify$/);
      await page.getByLabel(/6-digit authenticator code/).fill(await freshTotpCode(manualSecret));
      await page.getByRole("button", { name: "Verify and sign in" }).click();
      await expect(page).toHaveURL(/\/hq$/);
      await expect(
        page.getByRole("heading", { level: 1, name: "Global Administration" }),
      ).toBeVisible();
    } finally {
      if (userId) {
        const grants = await db
          .select({ id: schema.roleAssignment.id })
          .from(schema.roleAssignment)
          .where(eq(schema.roleAssignment.userId, userId));
        const grantIds = grants.map((g) => g.id);
        await db
          .delete(schema.auditLog)
          .where(
            or(
              eq(schema.auditLog.actorUserId, userId),
              eq(schema.auditLog.entityId, userId),
              ...(grantIds.length > 0 ? [inArray(schema.auditLog.entityId, grantIds)] : []),
            ),
          );
        await db.delete(schema.activationToken).where(eq(schema.activationToken.userId, userId));
        await db.delete(schema.roleAssignment).where(eq(schema.roleAssignment.userId, userId));
        await db.delete(schema.twoFactor).where(eq(schema.twoFactor.userId, userId));
        await db.delete(schema.verification).where(eq(schema.verification.value, userId));
        await db.delete(schema.session).where(eq(schema.session.userId, userId));
        await db.delete(schema.account).where(eq(schema.account.userId, userId));
        await db.delete(schema.user).where(eq(schema.user.id, userId));
        bucketKeys.push(hashRateLimitKey("reauth-user", userId, secret));
      }
      await db
        .delete(schema.rateLimitBucket)
        .where(inArray(schema.rateLimitBucket.key, bucketKeys));
      await pool.end();
    }
  });

  test("auth pages pass axe checks without horizontal overflow", async ({ page }) => {
    for (const path of [
      "/login",
      "/forgot-password",
      "/reset-password",
      "/reset-password?token=sample",
      "/set-password",
      "/set-password?token=sample",
      "/mfa/verify",
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await expectNoOverflowAndAxeClean(page, path);
    }
  });
});
