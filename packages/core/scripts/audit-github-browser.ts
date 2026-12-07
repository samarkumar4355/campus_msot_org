import { writeFileSync } from "node:fs";

import { chromium, expect } from "@playwright/test";
import { and, eq } from "drizzle-orm";

import { assertLocalDisposableDatabase, closeDb, getDb, schema } from "@campus-msot/db";

const databaseUrl = process.env.DATABASE_URL,
  email = process.env.DEMO_GITHUB_LIVE_EMAIL,
  password = process.env.DEMO_GITHUB_LIVE_PASSWORD;
if (!databaseUrl || !email || !password) throw new Error("Local DEMO login required");
assertLocalDisposableDatabase(databaseUrl, { allowed: "dev-or-test" });
const baseURL = process.env.GITHUB_LIVE_BASE_URL ?? "http://localhost:3100";
if (!/^http:\/\/localhost:(3000|3100)$/.test(baseURL)) throw new Error("Local browser audit only");
const db = getDb(),
  browser = await chromium.launch();
try {
  const [account] = await db
    .select()
    .from(schema.externalAccount)
    .where(
      and(
        eq(schema.externalAccount.platform, "github"),
        eq(schema.externalAccount.handleNormalized, "rishav-raj-genx"),
        eq(schema.externalAccount.active, true),
      ),
    )
    .limit(1);
  if (!account?.ownershipVerifiedAt)
    throw new Error("Owner must complete real browser OAuth first");
  const [metrics] = await db
    .select()
    .from(schema.ossMetricsCurrent)
    .where(eq(schema.ossMetricsCurrent.studentId, account.studentId));
  if (!metrics) throw new Error("Worker sync required");
  const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  await page.goto("/login");
  await page.getByLabel(/Email/).fill(email);
  await page.getByLabel(/Password/).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login$/);
  await page.goto("/app/onboarding");
  if (page.url().includes("/app/onboarding")) {
    // Only the explicitly labelled DEMO live-test student is edited. Real profile data is untouched.
    await expect(
      page.getByText("DEMO GitHub Owner Verification", { exact: true }).first(),
    ).toBeVisible();
    await page.getByLabel(/^LinkedIn/).fill("demo-phase12-owner");
    await page.getByLabel(/^Resume URL/).fill("https://drive.google.com/file/d/DEMO-phase12/view");
    await page.getByLabel(/^LeetCode/).fill("demo_phase12_owner");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page).toHaveURL(/step=2/);
    await page.getByRole("link", { name: "Skip for now" }).click();
    await page.getByRole("button", { name: "Finish and open the portal" }).click();
    await expect(page).toHaveURL(/\/app\?welcome=1$/);
  }
  await page.goto("/app/open-source");
  const summary = page.getByRole("region", { name: "Open Source summary" });
  for (const [label, value] of [
    ["Total", metrics.totalQualifying],
    ["Open", metrics.open],
    ["Merged", metrics.merged],
    ["Closed (not merged)", metrics.closedUnmerged],
    ["Repositories", metrics.reposCount],
    ["Organisations", metrics.orgsCount],
  ] as const) {
    const definition = summary
      .locator("dl > div")
      .filter({
        has: page.locator("dt", { hasText: new RegExp(`^${label.replace(/[()]/g, "\\$&")}$`) }),
      })
      .locator("dd");
    await expect(definition).toHaveText(String(value));
  }
  await expect(page.getByLabel("Ranking metric")).toHaveValue("merged");
  await expect(page.getByTestId("oss-scope")).toHaveText("Scope: Your cohort");
  await expect(page.getByText("You · pinned")).toBeVisible();
  await expect(summary).toContainText("Private contributions are not visible to us.");
  await page.screenshot({ path: "/tmp/p12-live-summary.png", fullPage: true });
  await page.goto(`/app/open-source/${account.handle}`);
  await expect(page.getByRole("heading", { name: "12-month activity" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^#/ }).first()).toBeVisible();
  const evidence = {
    login: account.handle,
    observedAt: new Date().toISOString(),
    viewport: 390,
    summary: {
      total: metrics.totalQualifying,
      open: metrics.open,
      merged: metrics.merged,
      closedUnmerged: metrics.closedUnmerged,
      repositories: metrics.reposCount,
      organisations: metrics.orgsCount,
    },
    defaultMetric: "merged",
    scope: "Your cohort",
    ownRowPinned: true,
    privateNoticePresent: true,
    detailVisible: true,
  };
  writeFileSync(
    new URL("../../../docs/reports/phase-12-live-browser.json", import.meta.url),
    JSON.stringify(evidence, null, 2) + "\n",
  );
  process.stdout.write(JSON.stringify(evidence) + "\n");
} finally {
  await browser.close();
  await closeDb();
}
