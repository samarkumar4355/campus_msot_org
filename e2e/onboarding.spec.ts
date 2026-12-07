/**
 * Prompt 10.3 E2E (AC-AUTH-03 completion part, AC-AUTH-05): an activated DEMO student with no
 * profile is sent from /app to /app/onboarding, can still open /practice, completes the required
 * links (live normalisation), skips the optional step, sees the members preview, finishes, and
 * reaches /app. Runs on desktop and at 390 px.
 */
import { randomInt, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { eq, inArray, sql } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { createAuth } from "@campus-msot/core/auth";
import { createLogger } from "@campus-msot/core/log";
import { hashRateLimitKey } from "@campus-msot/core/ratelimit";
import { assertLocalDisposableDatabase, createDb, createPool, schema } from "@campus-msot/db";

import { editProfileAndVerify } from "./profile-flow";
import { clearStudentPlatformData } from "./support/platform-cleanup";

if (existsSync(".env")) process.loadEnvFile(".env");

const PASSWORD = "onboarding-passphrase-2026";

async function provisionIncompleteStudent(email: string, tag: string) {
  const env = loadServerEnv();
  const dbUrl = env.DATABASE_URL_MIGRATOR ?? env.DATABASE_URL;
  if (!dbUrl || !env.BETTER_AUTH_SECRET) {
    throw new Error("DATABASE_URL and BETTER_AUTH_SECRET are required for onboarding E2E tests");
  }
  assertLocalDisposableDatabase(dbUrl, { allowed: "dev-or-test" });
  const pool = createPool(dbUrl, { max: 2, applicationName: "campus-msot-e2e-onboarding" });
  const db = createDb(pool);
  const auth = createAuth({
    db,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.APP_BASE_URL,
    nodeEnv: "development",
    logger: createLogger({ name: "e2e-onboarding", level: "silent" }),
  });

  const [campus] = await db
    .select({ id: schema.campus.id })
    .from(schema.campus)
    .where(eq(schema.campus.slug, "ghaziabad"))
    .limit(1);
  if (!campus) throw new Error("Expected seeded campus 'ghaziabad' (run db:seed:dev).");
  const [batch] = await db
    .select({ id: schema.batch.id })
    .from(schema.batch)
    .where(eq(schema.batch.campusId, campus.id))
    .limit(1);
  if (!batch) throw new Error("Expected a seeded batch on 'ghaziabad' (run db:seed:dev).");

  const userId = randomUUID();
  await db.insert(schema.user).values({
    id: userId,
    name: "DEMO Onboarding Student",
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
  const rollNo = `DEMO-ONB-${tag.toUpperCase()}`;
  await db.insert(schema.student).values({
    id: studentId,
    campusId: campus.id,
    rollNo,
    fullName: "DEMO Onboarding Student",
    officialEmail: email,
    phone: "+919812345678",
    status: "active",
    activatedAt: new Date(),
    userId,
  });
  await db.insert(schema.studentProfile).values({ studentId });
  await db.insert(schema.enrolment).values({
    studentId,
    batchId: batch.id,
    startsOn: "2026-07-01",
    isActive: true,
    reason: "admission",
  });

  const clientIp = `198.51.100.${randomInt(1, 254)}`;
  const rlKeys = [
    hashRateLimitKey("profile-save", studentId),
    hashRateLimitKey("login-ip", clientIp, env.BETTER_AUTH_SECRET),
    hashRateLimitKey("login-email", email, env.BETTER_AUTH_SECRET),
  ];

  return {
    clientIp,
    rollNo,
    async profileCompletedAt() {
      const [row] = await db
        .select({ at: schema.studentProfile.profileCompletedAt })
        .from(schema.studentProfile)
        .where(eq(schema.studentProfile.studentId, studentId));
      return row?.at ?? null;
    },
    async handles() {
      return db
        .select({
          platform: schema.externalAccount.platform,
          handle: schema.externalAccount.handle,
        })
        .from(schema.externalAccount)
        .where(eq(schema.externalAccount.studentId, studentId));
    },
    async cleanup() {
      try {
        await pool.query(
          "DELETE FROM audit_log WHERE actor_user_id::text = $1 OR entity_id::text = $2",
          [userId, studentId],
        );
        await db.execute(sql`DELETE FROM handle_conflict WHERE claimant_student_id = ${studentId}`);
        await clearStudentPlatformData(db, studentId);
        await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, studentId));
        await db
          .delete(schema.fieldVisibilityOverride)
          .where(eq(schema.fieldVisibilityOverride.studentId, studentId));
        await db
          .delete(schema.studentProfile)
          .where(eq(schema.studentProfile.studentId, studentId));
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

async function expectAxeClean(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    serious.map((v) => `${v.id}: ${v.help}`),
    label,
  ).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow, `${label}: no horizontal scroll`).toBe(false);
}

test.describe("onboarding gate (Prompt 10.3)", () => {
  test.describe.configure({ timeout: 120_000 });

  test("incomplete student: /app → onboarding, /practice open, required → skip → preview → finish → /app", async ({
    page,
  }, testInfo) => {
    const tag = `${testInfo.project.name.slice(0, 3)}${randomUUID().slice(0, 6)}`;
    const email = `demo.onboarding.${tag}@students.mirai.test`;
    const fixture = await provisionIncompleteStudent(email, tag);
    const handle = `demo-onb-${tag}`.toLowerCase();
    const codeforces = testInfo.project.name === "mobile-390" ? "MikeMirzayanov" : "tourist";
    try {
      await page.setExtraHTTPHeaders({ "x-forwarded-for": fixture.clientIp });
      await page.goto("/login");
      await page.getByLabel(/Email/).fill(email);
      await page.getByLabel(/Password/).fill(PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();

      // The zone home is gated: the incomplete profile lands on onboarding.
      await expect(page).toHaveURL(/\/app\/onboarding$/);
      await expect(
        page.getByRole("heading", { level: 1, name: "Complete your profile" }),
      ).toBeVisible();
      await page.goto("/app");
      await expect(page).toHaveURL(/\/app\/onboarding$/);

      // Practice and settings are not gated (AC-AUTH-05).
      await page.goto("/practice");
      await expect(page).toHaveURL(/\/practice$/);
      await page.goto("/app/me/settings");
      await expect(page).toHaveURL(/\/app\/me\/settings$/);

      // Step 1: roster fields are read-only text; live normalisation; wrong platform is caught.
      await page.goto("/app/onboarding");
      await expect(page.getByText(fixture.rollNo)).toBeVisible();
      await expect(page.getByRole("textbox", { name: /Roll number/ })).toHaveCount(0);
      await page.getByRole("textbox", { name: /^GitHub/ }).fill("https://gitlab.com/someone");
      await expect(page.getByText(/That is a GitLab link/)).toBeVisible();
      await page
        .getByRole("textbox", { name: /^GitHub/ })
        .fill(`https://github.com/${handle}?tab=repositories`);
      await expect(page.getByText(`✓ https://github.com/${handle}`)).toBeVisible();
      await page.getByLabel(/^LinkedIn/).fill(`linkedin.com/in/${handle}`);
      await page.getByLabel(/^Resume URL/).fill(`https://drive.google.com/file/d/${tag}/view`);
      await page.getByLabel(/^LeetCode/).fill(handle.replaceAll("-", "_"));
      await expectAxeClean(page, "onboarding step 1");
      await page.getByRole("button", { name: "Save and continue" }).click();

      // Step 2 is optional: skip it.
      await expect(page).toHaveURL(/\/app\/onboarding\?step=2$/);
      await expect(page.getByRole("heading", { name: "Step 2: Optional details" })).toBeVisible();
      await page.getByRole("link", { name: "Skip for now" }).click();

      // Step 3: preview through the members projector (no email, phone or roll number).
      await expect(page).toHaveURL(/\/app\/onboarding\?step=3$/);
      const preview = page.getByTestId("member-preview");
      await expect(preview).toContainText("DEMO Onboarding Student");
      await expect(preview.getByRole("link", { name: "GitHub" })).toBeVisible();
      await expect(preview).not.toContainText(email);
      await expect(preview).not.toContainText("+919812345678");
      await expect(preview).not.toContainText(fixture.rollNo);
      await expect(preview.getByRole("link", { name: "Resume" })).toHaveCount(0);
      await page.getByLabel("Share my resume link with other students").check();
      await expect(preview.getByRole("link", { name: "Resume" })).toBeVisible();
      await expectAxeClean(page, "onboarding step 3");
      expect(await fixture.profileCompletedAt()).toBeNull();
      await page.getByRole("button", { name: "Finish and open the portal" }).click();

      // The portal is open now; onboarding sends a complete profile back to /app.
      await expect(page).toHaveURL(/\/app\?welcome=1$/);
      await expect(page.getByRole("heading", { level: 1, name: /Welcome,/ })).toBeVisible();
      expect(await fixture.profileCompletedAt()).toBeInstanceOf(Date);
      expect((await fixture.handles()).map((h) => h.platform).sort()).toEqual([
        "github",
        "leetcode",
      ]);
      await page.goto("/app/onboarding");
      await expect(page).toHaveURL(/\/app$/);
      await editProfileAndVerify(page, testInfo, {
        email,
        rollNo: fixture.rollNo,
        codeforces,
      });
      expect(await fixture.handles()).toContainEqual({
        platform: "codeforces",
        handle: codeforces,
      });
    } finally {
      await fixture.cleanup();
    }
  });
});
