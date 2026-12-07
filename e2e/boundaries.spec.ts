import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { createAuth } from "@campus-msot/core/auth";
import { createLogger } from "@campus-msot/core/log";
import { hashRateLimitKey } from "@campus-msot/core/ratelimit";
import { assertLocalDisposableDatabase, createDb, createPool, schema } from "@campus-msot/db";

if (existsSync(".env")) process.loadEnvFile(".env");

const TEST_PASSWORD = "boundary-passphrase-2026";
const silent = createLogger({ name: "e2e-boundaries", level: "silent" });
let ipOctet = 10;

async function provisionFixtureUser(options: {
  email: string;
  role: "student" | "campus_admin" | "super_admin";
  twoFactorEnabled?: boolean;
}) {
  const env = loadServerEnv();
  const dbUrl = env.DATABASE_URL_MIGRATOR ?? env.DATABASE_URL;
  if (!dbUrl || !env.BETTER_AUTH_SECRET) {
    throw new Error("DATABASE_URL and BETTER_AUTH_SECRET are required for boundary E2E tests");
  }
  assertLocalDisposableDatabase(dbUrl, { allowed: "dev-or-test" });
  const pool = createPool(dbUrl, { max: 2, applicationName: "campus-msot-e2e-boundary" });
  const db = createDb(pool);
  const auth = createAuth({
    db,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.APP_BASE_URL ?? "http://localhost:3100",
    nodeEnv: "development",
    logger: silent,
  });

  const [campus] = await db
    .select({ id: schema.campus.id, name: schema.campus.name })
    .from(schema.campus)
    .where(eq(schema.campus.slug, "ghaziabad"))
    .limit(1);
  if (!campus) {
    throw new Error("Expected seeded campus 'ghaziabad' in dev DB (run db:seed:dev).");
  }

  const userId = randomUUID();
  const [user] = await db
    .insert(schema.user)
    .values({
      id: userId,
      name: `E2E ${options.role}`,
      email: options.email.toLowerCase(),
      emailVerified: true,
      status: "active",
      twoFactorEnabled: options.twoFactorEnabled ?? false,
    })
    .returning();
  if (!user) throw new Error("Failed to insert fixture user");

  const ctx = await auth.$context;
  await db.insert(schema.account).values({
    id: randomUUID(),
    userId: user.id,
    accountId: user.id,
    providerId: "credential",
    password: await ctx.password.hash(TEST_PASSWORD),
  });

  let studentId: string | null = null;
  if (options.role === "student") {
    studentId = randomUUID();
    await db.insert(schema.student).values({
      id: studentId,
      campusId: campus.id,
      rollNo: `E2E-${userId.slice(0, 8)}`,
      fullName: "E2E Boundary Student",
      officialEmail: options.email.toLowerCase(),
      status: "active",
      userId: user.id,
    });
  } else if (options.role === "campus_admin") {
    await db.insert(schema.roleAssignment).values({
      id: randomUUID(),
      userId: user.id,
      role: "campus_admin",
      campusId: campus.id,
      title: "campus_manager",
    });
  } else if (options.role === "super_admin") {
    await db.insert(schema.roleAssignment).values({
      id: randomUUID(),
      userId: user.id,
      role: "super_admin",
    });
  }

  const clientIp = `198.51.100.${(ipOctet++ % 200) + 10}`;
  const rlKeys = [
    hashRateLimitKey("login-ip", clientIp, env.BETTER_AUTH_SECRET),
    hashRateLimitKey("login-email", options.email.toLowerCase(), env.BETTER_AUTH_SECRET),
  ];
  await db.delete(schema.rateLimitBucket).where(inArray(schema.rateLimitBucket.key, rlKeys));

  return {
    campusName: campus.name,
    clientIp,
    async enableTwoFactor() {
      await db
        .update(schema.user)
        .set({ twoFactorEnabled: true })
        .where(eq(schema.user.id, user.id));
    },
    async cleanup() {
      try {
        if (studentId) {
          await db.delete(schema.student).where(eq(schema.student.id, studentId));
        }
        await db.delete(schema.roleAssignment).where(eq(schema.roleAssignment.userId, user.id));
        await db.delete(schema.session).where(eq(schema.session.userId, user.id));
        await db.delete(schema.account).where(eq(schema.account.userId, user.id));
        await db.delete(schema.user).where(eq(schema.user.id, user.id));
        await db.delete(schema.rateLimitBucket).where(inArray(schema.rateLimitBucket.key, rlKeys));
      } finally {
        await pool.end();
      }
    },
  };
}

async function signInViaLogin(page: Page, email: string, clientIp: string) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": clientIp });
  await page.goto("/login");
  await page.getByLabel(/Email/).fill(email);
  await page.getByLabel(/Password/).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test.describe("Phase 5 route boundaries, public pages, headers, and zone guards", () => {
  test("anonymous: public pages render without student data and draft/practice boundaries hold", async ({
    page,
    request,
  }) => {
    // Landing page
    const homeRes = await page.goto("/");
    expect(homeRes?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Campus MSOT" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Practice (coming soon)" })).toHaveAttribute(
      "href",
      "/practice",
    );
    await expect(page.locator("body")).not.toContainText("DEMO Student");
    await expect(page.locator("body")).not.toContainText("@students.mirai.test");

    // Security headers on public response
    const csp = homeRes?.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("script-src 'self' 'nonce-");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(homeRes?.headers()["x-content-type-options"]).toBe("nosniff");
    expect(homeRes?.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(homeRes?.headers()["permissions-policy"]).toContain("camera=()");
    expect(homeRes?.headers()["x-request-id"]).toBeTruthy();

    // Public campus page (public fields only)
    const campusRes = await page.goto("/campuses/ghaziabad");
    expect(campusRes?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Ghaziabad");
    await expect(page.locator("body")).not.toContainText("DEMO Student");

    const missingCampus = await page.goto("/campuses/does-not-exist");
    expect([200, 404]).toContain(missingCampus?.status());
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
    expect(await missingCampus!.text()).not.toContain("DEMO Student");

    // Practice placeholder: honest status, zero interactive controls
    await page.goto("/practice");
    await expect(page.getByRole("heading", { level: 1, name: "Interview Practice" })).toBeVisible();
    await expect(page.getByText("Coming in a later milestone")).toBeVisible();
    const main = page.getByRole("main");
    await expect(main.locator("button, input, textarea, select")).toHaveCount(0);

    // Draft static pages
    for (const path of ["/about", "/help", "/privacy", "/terms"]) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(200);
      await expect(page.getByText("Draft, pending owner and legal review (OQ-24).")).toBeVisible();
    }

    // Reserved practice paths redirect (307) -> /practice
    for (const reserved of [
      "/practice/dsa",
      "/ide",
      "/ide/python",
      "/mock-tests",
      "/mock-tests/dsa",
      "/contests",
      "/learn/diagrams/tcp",
    ]) {
      const res = await request.get(reserved, { maxRedirects: 0 });
      expect(res.status(), reserved).toBe(307);
      expect(res.headers()["location"]).toMatch(/\/practice$/);
    }

    // Private zones redirect anonymous visitors -> /login?next=... with noindex + no-store
    for (const zone of ["/app", "/admin", "/hq"]) {
      const res = await request.get(zone, { maxRedirects: 0 });
      expect(res.status(), zone).toBe(307);
      expect(res.headers()["location"]).toContain(`/login?next=${encodeURIComponent(zone)}`);
      expect(res.headers()["x-robots-tag"]).toBe("noindex, nofollow");
      expect(res.headers()["cache-control"]).toBe("private, no-store");
    }

    // Member API returns 401 with no data + private headers
    const apiRes = await request.get("/api/v1/me");
    expect(apiRes.status()).toBe(401);
    expect(apiRes.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    expect(apiRes.headers()["cache-control"]).toBe("private, no-store");
    expect(await apiRes.text()).toBe("");

    // robots.txt and sitemap.xml
    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsText = await robotsRes.text();
    expect(robotsText).toContain("Disallow: /app");
    expect(robotsText).toContain("Disallow: /admin");
    expect(robotsText).toContain("Disallow: /hq");
    expect(robotsText).toContain("Disallow: /api");

    const sitemapRes = await request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain("/practice");
    expect(sitemapXml).toContain("/campuses/ghaziabad");
    expect(sitemapXml).not.toContain("/app");
    expect(sitemapXml).not.toContain("/admin");
    expect(sitemapXml).not.toContain("/hq");
  });

  test("student can access /app and is denied /admin and /hq", async ({ page }, testInfo) => {
    const email = `e2e-stu-zone-${testInfo.project.name}-${randomUUID().slice(0, 6)}@students.mirai.test`;
    const fixture = await provisionFixtureUser({ email, role: "student" });
    try {
      await signInViaLogin(page, email, fixture.clientIp);
      // Zone home for a student (Phase 5 A5); with no profile yet the gate shows onboarding.
      await expect(page).toHaveURL(/\/app\/onboarding$/);
      await expect(
        page.getByRole("heading", { level: 1, name: "Complete your profile" }),
      ).toBeVisible();

      for (const forbiddenZone of [
        "/admin",
        "/hq",
        "/admin/reports/readiness",
        "/hq/reports/action-required",
      ]) {
        await page.goto(forbiddenZone);
        await expect(
          page.getByRole("heading", { level: 2, name: "You don't have access to this" }),
        ).toBeVisible();
        await expect(page.locator("[data-report]")).toHaveCount(0);
      }
    } finally {
      await fixture.cleanup();
    }
  });

  test("campus admin can access /admin and is denied /hq", async ({ page }, testInfo) => {
    const email = `e2e-ca-zone-${testInfo.project.name}-${randomUUID().slice(0, 6)}@staff.mirai.test`;
    const fixture = await provisionFixtureUser({ email, role: "campus_admin" });
    try {
      await signInViaLogin(page, email, fixture.clientIp);
      // Zone home for a campus admin (Phase 5 A5).
      await expect(page).toHaveURL(/\/admin$/);
      await expect(page.getByRole("heading", { level: 1, name: fixture.campusName })).toBeVisible();

      await page.goto("/hq");
      await expect(
        page.getByRole("heading", { level: 2, name: "You don't have access to this" }),
      ).toBeVisible();
    } finally {
      await fixture.cleanup();
    }
  });

  test("Super Admin without TOTP is held at /mfa/setup and unlocked once TOTP is enabled", async ({
    page,
  }, testInfo) => {
    const email = `e2e-sa-zone-${testInfo.project.name}-${randomUUID().slice(0, 6)}@staff.mirai.test`;
    const fixture = await provisionFixtureUser({
      email,
      role: "super_admin",
      twoFactorEnabled: false,
    });
    try {
      await signInViaLogin(page, email, fixture.clientIp);
      await expect(page).toHaveURL(/\/mfa\/setup$/);

      await page.goto("/hq");
      await expect(page).toHaveURL(/\/mfa\/setup$/);

      await fixture.enableTwoFactor();
      await page.goto("/hq");
      await expect(
        page.getByRole("heading", { level: 1, name: "Global Administration" }),
      ).toBeVisible();
    } finally {
      await fixture.cleanup();
    }
  });
});
