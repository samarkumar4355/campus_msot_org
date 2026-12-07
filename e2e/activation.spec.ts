/**
 * Prompt 6.3 E2E: full student activation through Mailpit with a DEMO roster student.
 * /activate → email → /activate/verify (wrong roll number, then correct) → session → /app/onboarding.
 */
import { randomInt, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

import { expect, test } from "@playwright/test";
import { and, eq, inArray } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { hashRateLimitKey } from "@campus-msot/core/ratelimit";
import { assertLocalDisposableDatabase, createDb, createPool, schema } from "@campus-msot/db";

import { editProfileAndVerify } from "./profile-flow";
import { clearStudentPlatformData } from "./support/platform-cleanup";

if (existsSync(".env")) process.loadEnvFile(".env");

const MAILPIT_BASE = `http://127.0.0.1:${process.env.MAILPIT_UI_PORT ?? "8025"}`;
const PASSWORD = "demo-activation-pass-1";

interface MailpitSummary {
  ID: string;
  Subject: string;
}

async function mailpitSearch(toEmail: string): Promise<MailpitSummary[]> {
  const res = await fetch(
    `${MAILPIT_BASE}/api/v1/search?query=${encodeURIComponent(`to:${toEmail}`)}`,
  );
  if (!res.ok) return [];
  return ((await res.json()) as { messages: MailpitSummary[] }).messages;
}

async function waitForMailText(toEmail: string, subject: string): Promise<string> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const match = (await mailpitSearch(toEmail)).find((m) => m.Subject.includes(subject));
    if (match) {
      const res = await fetch(`${MAILPIT_BASE}/api/v1/message/${encodeURIComponent(match.ID)}`);
      if (res.ok) return ((await res.json()) as { Text: string }).Text;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for "${subject}" to ${toEmail}`);
}

function openDb(owner = false) {
  const env = loadServerEnv();
  const url = owner ? (env.DATABASE_URL_MIGRATOR ?? env.DATABASE_URL) : env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required for activation E2E");
  assertLocalDisposableDatabase(url, { allowed: "dev-or-test" });
  const pool = createPool(url, { max: 2, applicationName: "campus-msot-e2e-activation" });
  return { db: createDb(pool), pool };
}

test.describe("student activation (Prompt 6.3)", () => {
  test("DEMO roster student activates through Mailpit and lands on /app/onboarding", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    const suffix = randomUUID().slice(0, 8);
    const email = `demo.activate.${testInfo.project.name}.${suffix}@students.mirai.test`;
    const rollNo = `DEMO-E2E-${suffix.toUpperCase()}`;
    const clientIp = `198.51.100.${randomInt(1, 254)}`;
    const { db, pool } = openDb();

    const [campus] = await db
      .select({ id: schema.campus.id })
      .from(schema.campus)
      .where(eq(schema.campus.slug, "ghaziabad"))
      .limit(1);
    if (!campus) throw new Error("Expected seeded campus 'ghaziabad' (run db:seed:dev).");

    const [student] = await db
      .insert(schema.student)
      .values({
        campusId: campus.id,
        rollNo,
        fullName: `DEMO Activation ${suffix}`,
        officialEmail: email,
        status: "invited",
      })
      .returning({ id: schema.student.id });
    if (!student) throw new Error("failed to create DEMO student");

    const [batch] = await db
      .select({ id: schema.batch.id })
      .from(schema.batch)
      .where(eq(schema.batch.campusId, campus.id))
      .limit(1);
    if (!batch) throw new Error("Expected seeded batch for activation onboarding trace.");
    await db.insert(schema.enrolment).values({
      studentId: student.id,
      batchId: batch.id,
      startsOn: "2026-07-01",
      reason: "admission",
      isActive: true,
    });

    try {
      await page.setExtraHTTPHeaders({ "x-forwarded-for": clientIp });

      // 1. Request the link: generic response.
      await page.goto("/activate");
      await page.getByLabel(/official email/i).fill(email);
      const [response] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.request().method() === "POST" &&
            new URL(response.url()).pathname === "/activate",
          { timeout: 20_000 },
        ),
        page.getByRole("button", { name: /activation link/i }).click(),
      ]);
      expect(response.ok()).toBe(true);
      expect(await response.finished()).toBeNull();
      await expect(page.getByRole("status")).toContainText("If you're eligible");

      // 2. Read the single-use link from Mailpit and open it on this origin.
      const text = await waitForMailText(email, "Activate your Campus MSOT student account");
      const link = text.match(/https?:\/\/\S+\/activate\/verify\?token=\S+/)?.[0];
      expect(link).toBeTruthy();
      const verifyUrl = new URL(link!);
      const verifyPath = `${verifyUrl.pathname}${verifyUrl.search}`;
      await page.goto(verifyPath);
      await expect(
        page.getByRole("heading", { level: 1, name: "Complete student activation" }),
      ).toBeVisible();

      // 3. A wrong roll number gives a generic error and keeps the link usable.
      await page.getByLabel(/^Roll number/).fill("NOT-MY-ROLL");
      await page.getByLabel(/^Password/).fill(PASSWORD);
      await page.getByLabel(/^Confirm password/).fill(PASSWORD);
      await page.getByRole("button", { name: "Activate account" }).click();
      await expect(
        page.getByRole("alert").filter({ hasText: "Verification failed" }),
      ).toBeVisible();

      // 4. The correct roll number activates, signs in and redirects to onboarding (AC-AUTH-03).
      await page.getByLabel(/^Roll number/).fill(rollNo.toLowerCase());
      await page.getByLabel(/^Password/).fill(PASSWORD);
      await page.getByLabel(/^Confirm password/).fill(PASSWORD);
      await page.getByRole("button", { name: "Activate account" }).click();
      await expect(page).toHaveURL(/\/app\/onboarding$/);
      await expect(
        page.getByRole("heading", { level: 1, name: "Complete your profile" }),
      ).toBeVisible();

      const [activated] = await db
        .select({ status: schema.student.status, userId: schema.student.userId })
        .from(schema.student)
        .where(eq(schema.student.id, student.id));
      expect(activated?.status).toBe("active");
      expect(activated?.userId).toBeTruthy();

      const handle = `demo-act-${suffix}`;
      await page.getByRole("textbox", { name: /^GitHub/ }).fill(handle);
      await page.getByLabel(/^LinkedIn/).fill(`linkedin.com/in/${handle}`);
      await page.getByLabel(/^Resume URL/).fill(`https://drive.google.com/file/d/${suffix}/view`);
      await page.getByLabel(/^LeetCode/).fill(handle.replaceAll("-", "_"));
      await page.getByRole("button", { name: "Save and continue" }).click();
      await expect(page.getByRole("heading", { name: "Step 2: Optional details" })).toBeVisible();
      await page.getByRole("link", { name: "Skip for now" }).click();
      await page.getByRole("button", { name: "Finish and open the portal" }).click();
      await expect(page.getByRole("heading", { level: 1, name: /Welcome,/ })).toBeVisible();
      const codeforces = testInfo.project.name === "mobile-390" ? "MikeMirzayanov" : "tourist";
      await editProfileAndVerify(page, testInfo, { email, rollNo, codeforces });
      const [linked] = await db
        .select({ handle: schema.externalAccount.handle })
        .from(schema.externalAccount)
        .where(
          and(
            eq(schema.externalAccount.studentId, student.id),
            eq(schema.externalAccount.platform, "codeforces"),
          ),
        );
      expect(linked?.handle).toBe(codeforces);

      // 5. Phase 6 trace (A5): Settings (open while the profile is incomplete) → Sign out everywhere.
      await page.goto("/app/me/settings");
      await expect(page).toHaveURL(/\/app\/me\/settings$/);
      await expect(page.getByText("This device")).toBeVisible();
      await page.getByRole("button", { name: "Sign out everywhere" }).click();
      await expect(page).toHaveURL(/\/login\?loggedOut=1$/);
      await page.goto("/app");
      await expect(page).toHaveURL(/\/login\?next=%2Fapp$/);

      // 6. The link is single-use.
      await page.goto(verifyPath);
      await expect(page.getByRole("alert").filter({ hasText: "already been used" })).toBeVisible();
    } finally {
      const [row] = await db
        .select({ userId: schema.student.userId })
        .from(schema.student)
        .where(eq(schema.student.id, student.id));
      const owner = openDb(true);
      try {
        await owner.pool.query("DELETE FROM audit_log WHERE entity_id = $1 OR actor_user_id = $2", [
          student.id,
          row?.userId ?? null,
        ]);
        await db
          .delete(schema.fieldVisibilityOverride)
          .where(eq(schema.fieldVisibilityOverride.studentId, student.id));
        await clearStudentPlatformData(db, student.id);
        await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, student.id));
        await db
          .delete(schema.studentProfile)
          .where(eq(schema.studentProfile.studentId, student.id));
        await db
          .delete(schema.rateLimitBucket)
          .where(eq(schema.rateLimitBucket.key, hashRateLimitKey("profile-save", student.id)));
        await owner.db.transaction(async (tx) => {
          await tx
            .select({ id: schema.student.id })
            .from(schema.student)
            .where(eq(schema.student.id, student.id))
            .for("update");
          await tx
            .delete(schema.activationToken)
            .where(eq(schema.activationToken.studentId, student.id));
          await tx.delete(schema.student).where(eq(schema.student.id, student.id));
        });
        if (row?.userId) {
          await db.delete(schema.session).where(eq(schema.session.userId, row.userId));
          await db.delete(schema.account).where(eq(schema.account.userId, row.userId));
          await db.delete(schema.user).where(inArray(schema.user.id, [row.userId]));
        }
      } finally {
        await owner.pool.end();
        await pool.end();
      }
      const ids = (await mailpitSearch(email)).map((m) => m.ID);
      if (ids.length > 0) {
        await fetch(`${MAILPIT_BASE}/api/v1/messages`, {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ IDs: ids }),
        }).catch(() => undefined);
      }
    }
  });
});
