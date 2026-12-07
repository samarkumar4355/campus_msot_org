import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";

import { transactionQueue } from "@campus-msot/core/jobs";
import { createLogger } from "@campus-msot/core/log";
import { codeforcesJobs } from "@campus-msot/core/sync";
import { schema } from "@campus-msot/db";
import { CodeforcesAdapter } from "@campus-msot/integrations/codeforces";

import { openOwnerDb, provisionUser, removeUser, seriousAxeViolations, signIn } from "./support/hq";
import { clearStudentPlatformData } from "./support/platform-cleanup";

// This acceptance trace deliberately calls the real public provider. An outage must fail the
// release gate rather than substitute a fixture for live student-card evidence.
test("live Codeforces link → worker stats → Updated; simulated 503 keeps values; live canary", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const { db, pool, env } = openOwnerDb();
  const user = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.cf.trace.${randomUUID()}@students.mirai.test`,
    name: "DEMO Codeforces Audit",
  });
  const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "ghaziabad"));
  if (!campus) throw new Error("Expected seeded campus");
  const [batch] = await db
    .select()
    .from(schema.batch)
    .where(eq(schema.batch.campusId, campus.id))
    .limit(1);
  if (!batch) throw new Error("Expected seeded batch");
  const tag = `demo-cf-${randomUUID().slice(0, 8)}`;
  const [student] = await db
    .insert(schema.student)
    .values({
      userId: user.userId,
      campusId: campus.id,
      fullName: "DEMO Codeforces Audit",
      officialEmail: user.email,
      rollNo: tag.toUpperCase(),
      status: "active",
      activatedAt: new Date(),
    })
    .returning();
  if (!student) throw new Error("Expected DEMO student");
  const boss = transactionQueue(db);
  let canaryId: string | null = null;
  try {
    await db.insert(schema.studentProfile).values({
      studentId: student.id,
      githubUrl: `https://github.com/${tag}`,
      linkedinUrl: `https://www.linkedin.com/in/${tag}`,
      resumeUrl: `https://drive.google.com/file/d/${tag}/view`,
      profileCompletedAt: new Date(),
    });
    await db.insert(schema.externalAccount).values([
      {
        studentId: student.id,
        platform: "github",
        handle: tag,
        handleNormalized: tag,
        profileUrl: `https://github.com/${tag}`,
        active: true,
      },
      {
        studentId: student.id,
        platform: "leetcode",
        handle: tag,
        handleNormalized: tag,
        profileUrl: `https://leetcode.com/u/${tag}/`,
        active: true,
      },
    ]);
    await db.insert(schema.enrolment).values({
      studentId: student.id,
      batchId: batch.id,
      startsOn: "2026-07-01",
      isActive: true,
      reason: "admission",
    });
    await signIn(page, user);
    await expect(page).toHaveURL(/\/app$/);
    await page.goto("/app/me/profile");
    const card = page.getByTestId("codeforces-card");
    await expect(card.locator('[data-state="not_linked"]')).toBeVisible();
    await page.getByRole("textbox", { name: /^Codeforces/ }).fill("MikeMirzayanov");
    await page.getByRole("button", { name: "Save profile", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Profile saved." })).toBeVisible();
    const [account] = await db
      .select()
      .from(schema.externalAccount)
      .where(
        and(
          eq(schema.externalAccount.studentId, student.id),
          eq(schema.externalAccount.platform, "codeforces"),
          eq(schema.externalAccount.active, true),
        ),
      );
    if (!account) throw new Error("Link action did not create the Codeforces account");
    await expect
      .poll(
        async () =>
          (
            await db
              .select()
              .from(schema.platformSyncState)
              .where(eq(schema.platformSyncState.externalAccountId, account.id))
          )[0]?.status,
        // The first live provider job in a fresh full-suite worker can include queue warm-up and
        // provider backoff. Keep the gate live, but do not mistake that bounded delay for failure.
        { timeout: 120_000 },
      )
      .toBe("ok");
    const jobs = await boss.findJobs("sync.codeforces.detail", {
      data: { externalAccountId: account.id },
    });
    const detailId = jobs[0]?.id;
    if (!detailId) throw new Error("No transactionally enqueued detail job found");
    await expect
      .poll(async () => (await boss.findJobs("sync.codeforces.detail", { id: detailId }))[0]?.state)
      .toBe("completed");
    const [metrics] = await db
      .select()
      .from(schema.codingMetricsCurrent)
      .where(
        and(
          eq(schema.codingMetricsCurrent.studentId, student.id),
          eq(schema.codingMetricsCurrent.platform, "codeforces"),
        ),
      );
    const [beforeState] = await db
      .select()
      .from(schema.platformSyncState)
      .where(eq(schema.platformSyncState.externalAccountId, account.id));
    const [cursor] = await db
      .select()
      .from(schema.codeforcesCursor)
      .where(eq(schema.codeforcesCursor.externalAccountId, account.id));
    if (!metrics || !beforeState || !cursor)
      throw new Error("Live worker did not persist metrics/state/cursor");
    expect(metrics.source).toBe("api");
    expect(metrics.solvedTotal).toBeGreaterThan(0);
    await page.reload();
    await expect(card.locator('[data-state="ok"]')).toContainText("Updated");
    const field = (label: string) =>
      card
        .locator("dl > div")
        .filter({ has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) })
        .locator("dd");
    await expect(field("Solved")).toHaveText(String(metrics.solvedTotal));
    await expect(field("Contests")).toHaveText(String(metrics.contestsCount));
    await expect(field("Rating")).toHaveText(
      metrics.rating === null ? "Not available" : String(metrics.rating),
    );
    await page.screenshot({
      path: testInfo.outputPath("codeforces-live-updated.png"),
      fullPage: true,
    });
    const failureAdapter = new CodeforcesAdapter({
      http: {
        maxRetries: 0,
        fetch: () => Promise.resolve(new Response("Service unavailable", { status: 503 })),
      },
    });
    await expect(
      codeforcesJobs(failureAdapter).detail.handler(
        { externalAccountId: account.id, user: { handle: account.handle } },
        {
          db,
          logger: createLogger({ name: "audit-failure-simulation", level: "silent" }),
          jobId: "simulated-503",
          attempt: 1,
        },
      ),
    ).rejects.toThrow("codeforces_sync_failed");
    const [afterMetrics] = await db
      .select()
      .from(schema.codingMetricsCurrent)
      .where(
        and(
          eq(schema.codingMetricsCurrent.studentId, student.id),
          eq(schema.codingMetricsCurrent.platform, "codeforces"),
        ),
      );
    const [afterState] = await db
      .select()
      .from(schema.platformSyncState)
      .where(eq(schema.platformSyncState.externalAccountId, account.id));
    expect(afterMetrics).toEqual(metrics);
    expect(afterState?.lastSuccessAt).toEqual(beforeState.lastSuccessAt);
    expect(afterState?.failureReason).toBe("upstream_error");
    expect(
      (
        await db
          .select()
          .from(schema.codeforcesCursor)
          .where(eq(schema.codeforcesCursor.externalAccountId, account.id))
      )[0],
    ).toEqual(cursor);
    await page.reload();
    await expect(card.locator('[data-state="fetch_failed"]')).toContainText("Couldn't refresh");
    await expect(field("Solved")).toHaveText(String(metrics.solvedTotal));
    await expect(field("Contests")).toHaveText(String(metrics.contestsCount));
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
    ).toBe(false);
    await page.screenshot({
      path: testInfo.outputPath("codeforces-failure-keeps-values.png"),
      fullPage: true,
    });
    canaryId = await boss.send(
      "canary.codeforces",
      { kind: "canary" },
      { singletonKey: "canary.codeforces" },
    );
    if (!canaryId) throw new Error("Live canary was not queued");
    await expect
      .poll(async () => (await boss.findJobs("canary.codeforces", { id: canaryId! }))[0]?.state, {
        timeout: 60_000,
      })
      .toBe("completed");
    const [health] = await db
      .select()
      .from(schema.adapterHealth)
      .where(eq(schema.adapterHealth.platform, "codeforces"));
    expect(health?.degraded).toBe(false);
    expect(health?.lastCanaryOkAt).toBeInstanceOf(Date);
    process.stdout.write(
      `${JSON.stringify({ evidence: "live_codeforces_trace", project: testInfo.project.name, handle: account.handle, solvedTotal: metrics.solvedTotal, contestsCount: metrics.contestsCount, rating: metrics.rating, lastSuccessAt: beforeState.lastSuccessAt, preservedOn503: true, canaryHealthy: !health?.degraded })}\n`,
    );
    await page.goto("/hq/jobs");
    await expect(page.getByText("You don't have access to this", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Jobs", exact: true })).toHaveCount(0);
  } finally {
    if (canaryId) await boss.deleteJob("canary.codeforces", canaryId);
    await clearStudentPlatformData(db, student.id);
    await db
      .delete(schema.fieldVisibilityOverride)
      .where(eq(schema.fieldVisibilityOverride.studentId, student.id));
    await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, student.id));
    await db
      .delete(schema.readinessScoreCurrent)
      .where(eq(schema.readinessScoreCurrent.studentId, student.id));
    await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, student.id));
    await db.delete(schema.student).where(eq(schema.student.id, student.id));
    await removeUser(db, user.userId);
    await pool.end();
  }
});
