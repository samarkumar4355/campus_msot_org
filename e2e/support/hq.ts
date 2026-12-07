/**
 * Shared E2E helpers for Phase 7 HQ flows. Synthetic users only (`.test` TLD, G5); everything a test
 * creates is removed again through the owner connection (the dev DB is local and disposable).
 */
import { randomInt, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { eq, inArray } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { createAuth } from "@campus-msot/core/auth";
import { createLogger } from "@campus-msot/core/log";
import { hashRateLimitKey } from "@campus-msot/core/ratelimit";
import { assertLocalDisposableDatabase, createDb, createPool, schema } from "@campus-msot/db";

import type { Page } from "@playwright/test";

if (existsSync(".env")) process.loadEnvFile(".env");

export const E2E_PASSWORD = "hq-e2e-passphrase-2026";
const silent = createLogger({ name: "e2e-hq", level: "silent" });

export const MAILPIT_BASE = `http://127.0.0.1:${process.env.MAILPIT_UI_PORT ?? "8025"}`;

/** Owner connection to the local dev DB (refuses anything that is not local `_dev`/`_test`). */
export function openOwnerDb() {
  const env = loadServerEnv();
  const url = env.DATABASE_URL_MIGRATOR ?? env.DATABASE_URL;
  if (!url || !env.BETTER_AUTH_SECRET) {
    throw new Error("DATABASE_URL and BETTER_AUTH_SECRET are required for HQ E2E tests");
  }
  assertLocalDisposableDatabase(url, { allowed: "dev-or-test" });
  const pool = createPool(url, { max: 2, applicationName: "campus-msot-e2e-hq" });
  return { db: createDb(pool), pool, env };
}

export type OwnerDb = ReturnType<typeof openOwnerDb>["db"];

export interface ProvisionedUser {
  readonly userId: string;
  readonly email: string;
  readonly clientIp: string;
}

/** A user with a credential password; optionally a grant. Clears their login rate-limit buckets. */
export async function provisionUser(
  db: OwnerDb,
  secret: string,
  options: { email: string; name?: string; twoFactorEnabled?: boolean },
): Promise<ProvisionedUser> {
  const auth = createAuth({
    db,
    secret,
    baseURL: process.env.APP_BASE_URL ?? "http://localhost:3100",
    nodeEnv: "development",
    logger: silent,
  });
  const email = options.email.toLowerCase();
  const [user] = await db
    .insert(schema.user)
    .values({
      id: randomUUID(),
      name: options.name ?? "E2E HQ user",
      email,
      emailVerified: true,
      status: "active",
      twoFactorEnabled: options.twoFactorEnabled ?? false,
    })
    .returning();
  if (!user) throw new Error("failed to insert E2E user");
  const ctx = await auth.$context;
  await db.insert(schema.account).values({
    id: randomUUID(),
    userId: user.id,
    accountId: user.id,
    providerId: "credential",
    password: await ctx.password.hash(E2E_PASSWORD),
  });
  const clientIp = `198.51.100.${randomInt(10, 250)}`;
  await db
    .delete(schema.rateLimitBucket)
    .where(
      inArray(schema.rateLimitBucket.key, [
        hashRateLimitKey("login-ip", clientIp, secret),
        hashRateLimitKey("login-email", email, secret),
      ]),
    );
  return { userId: user.id, email, clientIp };
}

/** Remove a provisioned user and everything that references it (grants, sessions, tokens). */
export async function removeUser(db: OwnerDb, userId: string): Promise<void> {
  await db.delete(schema.activationToken).where(eq(schema.activationToken.userId, userId));
  await db.delete(schema.roleAssignment).where(eq(schema.roleAssignment.userId, userId));
  await db.delete(schema.session).where(eq(schema.session.userId, userId));
  await db.delete(schema.twoFactor).where(eq(schema.twoFactor.userId, userId));
  await db.delete(schema.account).where(eq(schema.account.userId, userId));
  await db.update(schema.student).set({ userId: null }).where(eq(schema.student.userId, userId));
  await db.delete(schema.user).where(eq(schema.user.id, userId));
}

export async function signIn(page: Page, user: ProvisionedUser): Promise<void> {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": user.clientIp });
  await page.goto("/login");
  await page.getByLabel(/Email/).fill(user.email);
  await page.getByLabel(/Password/).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/**
 * A signed-in Super Admin on /hq. TOTP is marked enrolled after sign-in (the real TOTP enrolment is
 * covered by e2e/auth.spec.ts), so the session counts as freshly authenticated for 15 minutes.
 */
export async function signInSuperAdmin(
  page: Page,
  db: OwnerDb,
  secret: string,
  tag: string,
): Promise<ProvisionedUser> {
  const user = await provisionUser(db, secret, {
    email: `e2e-hq-${tag}-${randomUUID().slice(0, 8)}@hq.mirai.test`,
    name: "E2E Super Admin",
  });
  await db
    .insert(schema.roleAssignment)
    .values({ id: randomUUID(), userId: user.userId, role: "super_admin" });
  await signIn(page, user);
  await page.waitForURL(/\/mfa\/setup$/);
  await db
    .update(schema.user)
    .set({ twoFactorEnabled: true })
    .where(eq(schema.user.id, user.userId));
  await page.goto("/hq");
  return user;
}

interface MailpitSummary {
  ID: string;
  Subject: string;
}

/** Text body of the newest Mailpit message to `toEmail` whose subject contains `subject`. */
export async function waitForMailText(toEmail: string, subject: string): Promise<string> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const res = await fetch(
      `${MAILPIT_BASE}/api/v1/search?query=${encodeURIComponent(`to:${toEmail}`)}`,
    );
    if (res.ok) {
      const { messages } = (await res.json()) as { messages: MailpitSummary[] };
      const match = messages.find((m) => m.Subject.includes(subject));
      if (match) {
        const msg = await fetch(`${MAILPIT_BASE}/api/v1/message/${encodeURIComponent(match.ID)}`);
        if (msg.ok) return ((await msg.json()) as { Text: string }).Text;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for "${subject}" to ${toEmail}`);
}

/** Delete a campus created by a test, with its sections, batches and year-map rows. */
export async function removeCampus(db: OwnerDb, campusId: string): Promise<void> {
  const batches = await db
    .select({ id: schema.batch.id })
    .from(schema.batch)
    .where(eq(schema.batch.campusId, campusId));
  const batchIds = batches.map((b) => b.id);
  if (batchIds.length > 0) {
    await db
      .delete(schema.batchSessionYear)
      .where(inArray(schema.batchSessionYear.batchId, batchIds));
    await db.delete(schema.section).where(inArray(schema.section.batchId, batchIds));
    await db.delete(schema.batch).where(inArray(schema.batch.id, batchIds));
  }
  await db
    .delete(schema.allowedEmailDomain)
    .where(eq(schema.allowedEmailDomain.campusHintId, campusId));
  await db.delete(schema.campus).where(eq(schema.campus.id, campusId));
}

/** Serious or critical WCAG 2.2 AA violations on the current page (same rule set as the gallery). */
export async function seriousAxeViolations(page: Page): Promise<string[]> {
  await page.waitForLoadState("networkidle");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.nodes
          .map((n) => n.target.join(" "))
          .slice(0, 5)
          .join(", ")}`,
    );
}
