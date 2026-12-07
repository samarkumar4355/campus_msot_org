import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { persistGithubSync } from "@campus-msot/core/sync";
import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  signInSuperAdmin,
  type ProvisionedUser,
} from "./support/hq";
import { clearStudentPlatformData } from "./support/platform-cleanup";

import type { GithubPr } from "@campus-msot/integrations/github";

test("OSS separate counts, cohort scope, detail, admin reason, HQ policy and scoped exports", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const users: ProvisionedUser[] = [];
  const students: string[] = [];
  const contexts = [];
  const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "ghaziabad"));
  const [otherCampus] = await db
    .select()
    .from(schema.campus)
    .where(eq(schema.campus.slug, "jaipur"));
  if (!campus || !otherCampus) throw new Error("Expected seeded campuses");
  const batches = await db.select().from(schema.batch).where(eq(schema.batch.campusId, campus.id));
  const batch = batches[0];
  if (!batch) throw new Error("Expected seeded batch");
  const initialPolicies = await db.select().from(schema.ossPolicyVersion);
  const activePolicy = initialPolicies.find((r) => r.active);
  if (!activePolicy) throw new Error("Expected active OSS policy");
  let ownerId: string | undefined, repoId: string | undefined;
  const createdPolicyIds: string[] = [];
  try {
    const user = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
      email: `demo.oss.${tag}@students.mirai.test`,
      name: "DEMO OSS Student",
    });
    users.push(user);
    const handle = `demo-oss-${tag}`;
    const [student] = await db
      .insert(schema.student)
      .values({
        userId: user.userId,
        campusId: campus.id,
        rollNo: `DEMO-OSS-${tag}`,
        fullName: "DEMO OSS Student",
        officialEmail: user.email,
        status: "active",
        activatedAt: new Date(),
      })
      .returning();
    if (!student) throw new Error("DEMO student failed");
    students.push(student.id);
    await db.insert(schema.studentProfile).values({
      studentId: student.id,
      bio: "DEMO fixture, not live GitHub evidence",
      githubUrl: `https://github.com/${handle}`,
      linkedinUrl: `https://www.linkedin.com/in/${handle}`,
      resumeUrl: `https://drive.google.com/file/d/DEMO-${tag}/view`,
      profileCompletedAt: new Date(),
    });
    await db.insert(schema.enrolment).values({
      studentId: student.id,
      batchId: batch.id,
      startsOn: "2026-07-01",
      isActive: true,
      reason: "admission",
    });
    const githubId = `9900${Date.now()}`;
    const account = await db.transaction(async (tx) => {
      const [account] = await tx
        .insert(schema.externalAccount)
        .values({
          studentId: student.id,
          platform: "github",
          handle,
          handleNormalized: handle,
          profileUrl: `https://github.com/${handle}`,
          platformUserId: githubId,
          ownershipVerifiedAt: new Date(),
        })
        .returning();
      if (!account) throw new Error("DEMO account failed");
      await tx.insert(schema.platformSyncState).values({
        externalAccountId: account.id,
        status: "pending_first_sync",
        nextDueAt: new Date(Date.now() + 86400000),
      });
      return account;
    });
    await db.insert(schema.externalAccount).values({
      studentId: student.id,
      platform: "leetcode",
      handle,
      handleNormalized: handle,
      profileUrl: `https://leetcode.com/u/${handle}/`,
    });
    const ownerGithubId = `9800${Date.now()}`,
      repoGithubId = `9700${Date.now()}`;
    const prs: GithubPr[] = Array.from({ length: 3 }, (_, i) => ({
      githubId: `${repoGithubId}${i}`,
      nodeId: `PR_DEMO_${tag}_${i}`,
      number: i + 1,
      title: `DEMO ${["merged", "open", "closed"][i]} contribution`,
      htmlUrl: `https://github.com/demo-external-${tag}/repo/pull/${i + 1}`,
      state: i === 1 ? "open" : "closed",
      mergedAt: i === 0 ? new Date() : null,
      closedAt: i === 1 ? null : new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      isDraft: false,
      authorGithubId: githubId,
      authorLogin: handle,
      authorIsBot: false,
      labels: [],
      repository: {
        githubId: repoGithubId,
        fullName: `demo-external-${tag}/repo`,
        isFork: false,
        htmlUrl: `https://github.com/demo-external-${tag}/repo`,
        owner: {
          githubId: ownerGithubId,
          login: `demo-external-${tag}`,
          type: "Organization",
          htmlUrl: `https://github.com/demo-external-${tag}`,
        },
      },
    }));
    await persistGithubSync(
      db,
      account.id,
      {
        ok: true,
        data: {
          githubUserId: githubId,
          login: handle,
          prs,
          contributions365d: 42,
          restrictedContributions365d: 7,
          fetchedAt: new Date(),
        },
      },
      new Date(),
    );
    const [repo] = await db
      .select()
      .from(schema.ghRepository)
      .where(eq(schema.ghRepository.githubId, repoGithubId));
    repoId = repo?.id;
    ownerId = repo?.ownerId;
    await signIn(page, user);
    await expect(page).toHaveURL(/\/app$/);
    await page.goto("/app/open-source");
    await expect(
      page.getByRole("heading", { name: "Open Source Tracker", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Ranking metric")).toHaveValue("merged");
    await expect(page.getByTestId("oss-scope")).toHaveText("Scope: Your cohort");
    const summary = page.getByRole("region", { name: "Open Source summary" });
    for (const [label, count] of [
      ["Total", "3"],
      ["Open", "1"],
      ["Merged", "1"],
      ["Closed (not merged)", "1"],
      ["Repositories", "1"],
      ["Organisations", "1"],
    ])
      await expect(
        summary
          .locator("dl > div")
          .filter({
            has: page.locator("dt", {
              hasText: new RegExp(`^${label!.replace(/[()]/g, "\\$&")}$`),
            }),
          })
          .locator("dd"),
      ).toHaveText(count!);
    await expect(summary).toContainText("Private contributions are not visible to us.");
    await expect(page.getByText("You · pinned")).toBeVisible();
    expect((await page.request.get("/api/v1/exports/oss.leaderboard.csv")).status()).toBe(403);
    expect((await page.request.get("/api/v1/exports/oss.prs.csv")).status()).toBe(403);
    const foreignBatch = batches.find((r) => r.id !== batch.id);
    if (!foreignBatch) throw new Error("Need two seeded cohorts");
    await page.goto(`/app/open-source?batchId=${foreignBatch.id}`);
    await expect(
      page.getByRole("heading", { name: "You don't have access to this" }),
    ).toBeVisible();
    await page.goto(`/app/open-source/${handle}`);
    await expect(page.getByText("Counts toward readiness", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "12-month activity" })).toBeVisible();
    await expect(page.getByRole("link", { name: /#1 DEMO merged/ })).toHaveAttribute(
      "rel",
      "noopener noreferrer nofollow ugc",
    );
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
    await page.screenshot({ path: testInfo.outputPath("oss-detail.png"), fullPage: true });
    const anonymous = await browser.newContext();
    contexts.push(anonymous);
    const anon = await anonymous.newPage();
    anon.setDefaultTimeout(15000);
    await test.step("Anonymous request", () => anon.goto("/app/open-source"));
    await expect(anon).toHaveURL(/\/login\?next=/);
    const adminContext = await browser.newContext();
    contexts.push(adminContext);
    const adminPage = await adminContext.newPage();
    adminPage.setDefaultTimeout(15000);
    const admin = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
      email: `demo.oss.admin.${tag}@staff.mirai.test`,
      name: "DEMO OSS Admin",
    });
    users.push(admin);
    await db.insert(schema.roleAssignment).values({
      userId: admin.userId,
      role: "campus_admin",
      campusId: campus.id,
      title: "campus_manager",
    });
    await test.step("Campus admin signs in", () => signIn(adminPage, admin));
    await expect(adminPage).not.toHaveURL(/\/login$/);
    await test.step("Campus admin opens PR detail", () =>
      adminPage.goto(`/admin/open-source/${handle}`));
    const merged = adminPage.getByTestId(
      `oss-override-${testInfo.project.name === "mobile-390" ? "mobile" : "table"}-${prs[0]!.githubId}`,
    );
    await merged.getByLabel("Reason (required)").fill("DEMO disqualified by campus admin");
    expect(
      await adminPage.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    ).toBe(false);
    expect(await adminPage.evaluate(() => visualViewport?.scale ?? 1)).toBe(1);
    await test.step("Campus admin disqualifies PR", async () => {
      const submit = merged.getByRole("button", { name: "Disqualify PR" });
      await submit.focus();
      await expect(submit).toBeFocused();
      await submit.press("Enter");
    });
    await expect(adminPage).toHaveURL(/tab=open-source/);
    await expect(
      adminPage.getByText("Admin disqualification: DEMO disqualified by campus admin"),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByText("Admin disqualification: DEMO disqualified by campus admin"),
    ).toBeVisible();
    await expect(page.getByText("Counts toward readiness", { exact: true })).toHaveCount(0);
    await adminPage.goto("/admin/open-source");
    const exported = await adminPage.request.get(
      `/api/v1/exports/oss.leaderboard.csv?batchId=${batch.id}`,
    );
    expect(exported.status()).toBe(200);
    expect(await exported.text()).toContain(handle);
    const cross = await adminPage.request.get(
      `/api/v1/exports/oss.prs.csv?campusId=${otherCampus.id}`,
    );
    expect(cross.status()).toBe(403);
    const hqContext = await browser.newContext();
    contexts.push(hqContext);
    const hq = await hqContext.newPage();
    hq.setDefaultTimeout(15000);
    const hqUser = await signInSuperAdmin(hq, db, env.BETTER_AUTH_SECRET!, `oss-${tag}`);
    users.push(hqUser);
    await hq.goto("/hq/settings/oss");
    await hq
      .getByLabel("Internal owner denylist")
      .fill([...activePolicy.rules.internalOwnerDenylist, `demo-external-${tag}`].join("\n"));
    await hq.getByRole("button", { name: "Activate new policy version" }).click();
    await expect(hq.getByRole("status")).toContainText("Reclassification queued");
    const versions = await db.select().from(schema.ossPolicyVersion);
    createdPolicyIds.push(
      ...versions.filter((p) => !initialPolicies.some((old) => old.id === p.id)).map((p) => p.id),
    );
    await expect
      .poll(
        async () => {
          const [m] = await db
            .select()
            .from(schema.ossMetricsCurrent)
            .where(eq(schema.ossMetricsCurrent.studentId, student.id));
          return m?.totalQualifying;
        },
        { timeout: 30000 },
      )
      .toBe(0);
    await page.reload();
    await expect(page.getByText("excluded owner")).toHaveCount(2);
    await page.screenshot({ path: testInfo.outputPath("oss-reclassified.png"), fullPage: true });
  } finally {
    for (const context of contexts) await context.close();
    if (users.length) {
      const extra = await db
        .select({ id: schema.ossPolicyVersion.id })
        .from(schema.ossPolicyVersion)
        .where(
          inArray(
            schema.ossPolicyVersion.createdBy,
            users.map((u) => u.userId),
          ),
        );
      createdPolicyIds.push(...extra.map((p) => p.id));
    }
    // Restore the exact pre-test policy; fixtures never leave policy changes applied to local users.
    await db.transaction(async (tx) => {
      await tx
        .update(schema.ossPolicyVersion)
        .set({ active: false })
        .where(eq(schema.ossPolicyVersion.active, true));
      await tx
        .update(schema.ossPolicyVersion)
        .set({ active: true })
        .where(eq(schema.ossPolicyVersion.id, activePolicy.id));
      if (createdPolicyIds.length)
        await tx
          .delete(schema.ossPolicyVersion)
          .where(inArray(schema.ossPolicyVersion.id, createdPolicyIds));
    });
    for (const id of students) {
      await clearStudentPlatformData(db, id);
      await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, id));
      await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, id));
      await db.delete(schema.student).where(eq(schema.student.id, id));
    }
    if (repoId) await db.delete(schema.ghRepository).where(eq(schema.ghRepository.id, repoId));
    if (ownerId) await db.delete(schema.ghOwner).where(eq(schema.ghOwner.id, ownerId));
    for (const user of users) await removeUser(db, user.userId);
    await pool.end();
  }
});
