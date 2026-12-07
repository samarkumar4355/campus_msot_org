import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { and, eq, inArray, sql } from "drizzle-orm";

import { recomputeRanks, recomputeStudent } from "@campus-msot/core/scoring";
import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  signInSuperAdmin,
} from "./support/hq";

test("HQ freezes and compares quarters; student sees own cohort timeline", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const firstLabel = "2026-Q3";
  const secondLabel = "2026-Q4";
  const hq = await signInSuperAdmin(
    page,
    db,
    env.BETTER_AUTH_SECRET!,
    `snap-${testInfo.project.name}`,
  );
  const member = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.snapshot.${tag}@students.mirai.test`,
    name: "DEMO Snapshot Student",
  });
  const reviewer = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.snapshot.reviewer.${tag}@staff.mirai.test`,
    name: "DEMO Snapshot Reviewer",
  });
  const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "ghaziabad"));
  if (!campus) throw new Error("Expected DEMO campus");
  await db.insert(schema.roleAssignment).values({
    userId: reviewer.userId,
    role: "campus_admin",
    campusId: campus.id,
    title: "campus_manager",
  });
  const [batch] = await db
    .select()
    .from(schema.batch)
    .where(eq(schema.batch.campusId, campus.id))
    .limit(1);
  if (!batch) throw new Error("Expected DEMO batch");
  const [student] = await db
    .insert(schema.student)
    .values({
      userId: member.userId,
      campusId: campus.id,
      fullName: "DEMO Snapshot Student",
      officialEmail: member.email,
      rollNo: `DEMO-SNAP-${tag}`,
      status: "active",
      activatedAt: new Date(),
    })
    .returning();
  if (!student) throw new Error("Student insert failed");
  const mobile = testInfo.project.name === "mobile-390";
  const studentContext = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    isMobile: mobile,
    hasTouch: mobile,
  });
  const reviewerContext = await browser.newContext();
  const studentPage = await studentContext.newPage();
  const reviewerPage = await reviewerContext.newPage();
  let projectId: string | null = null;
  try {
    await db.insert(schema.studentProfile).values({
      studentId: student.id,
      githubUrl: `https://github.com/demo-snap-${tag}`,
      linkedinUrl: `https://www.linkedin.com/in/demo-snap-${tag}`,
      resumeUrl: `https://drive.google.com/file/d/demo-snap-${tag}/view`,
      profileCompletedAt: new Date(),
    });
    await db.insert(schema.externalAccount).values([
      {
        studentId: student.id,
        platform: "github",
        handle: `demo-snap-${tag}`,
        handleNormalized: `demo-snap-${tag}`,
        profileUrl: `https://github.com/demo-snap-${tag}`,
        active: true,
      },
      {
        studentId: student.id,
        platform: "leetcode",
        handle: `demo-snap-${tag}`,
        handleNormalized: `demo-snap-${tag}`,
        profileUrl: `https://leetcode.com/u/demo-snap-${tag}/`,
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
    await page.goto("/hq/readiness/snapshots");
    await expect(page.getByRole("heading", { name: "Quarterly snapshots" })).toBeVisible();
    await expect(page.getByText("No completed snapshots yet.")).toBeVisible();
    const createSnapshot = async (label: string) => {
      await page.getByLabel("Quarter label").fill(label);
      await page.getByRole("button", { name: "Create snapshot" }).click();
      await expect(page.getByText(`${label} queued. Refresh to see its status.`)).toBeVisible();
      await expect
        .poll(
          async () => {
            const [row] = await db
              .select({ status: schema.readinessSnapshot.status })
              .from(schema.readinessSnapshot)
              .where(eq(schema.readinessSnapshot.label, label));
            return row?.status;
          },
          { timeout: 90_000 },
        )
        .toBe("complete");
      await page.reload();
      await expect(page.getByText(`${label} · complete`)).toBeVisible();
    };
    await createSnapshot(firstLabel);
    const [firstScore] = await db
      .select({ total: schema.readinessSnapshotRow.total })
      .from(schema.readinessSnapshotRow)
      .innerJoin(
        schema.readinessSnapshot,
        eq(schema.readinessSnapshot.id, schema.readinessSnapshotRow.snapshotId),
      )
      .where(
        and(
          eq(schema.readinessSnapshot.label, firstLabel),
          eq(schema.readinessSnapshotRow.studentId, student.id),
        ),
      );
    if (!firstScore) throw new Error("First DEMO snapshot row missing");
    await signIn(studentPage, member);
    await expect(studentPage).toHaveURL(/\/app(?:\/|$)/);
    await studentPage.goto("/app");
    await expect(studentPage.getByText("No snapshot yet")).toHaveCount(0);
    const projectStep = studentPage.getByRole("link", {
      name: "Submit a deployed project for review",
    });
    await expect(projectStep).toBeVisible();
    await projectStep.click();
    await expect(studentPage).toHaveURL(/\/app\/me\/work\/new\?kind=project/);
    await studentPage.getByLabel(/^Title/).fill(`DEMO readiness project ${tag}`);
    await studentPage.getByLabel(/^Short description/).fill("DEMO deployed project for readiness");
    await studentPage
      .getByLabel(/^Full description/)
      .fill("DEMO project with a working live deployment");
    await studentPage.getByLabel(/^Category/).selectOption("personal");
    await studentPage.getByLabel(/^Your role/).fill("Developer");
    await studentPage.getByLabel(/^Live URL/).fill(`https://demo.example.test/readiness-${tag}`);
    await studentPage.getByRole("button", { name: "Submit for review" }).click();
    await expect(studentPage.getByTestId("work-status")).toHaveText("In review");
    projectId = new URL(studentPage.url()).pathname.split("/").at(-1) ?? null;
    if (!projectId) throw new Error("DEMO project ID missing");
    await signIn(reviewerPage, reviewer);
    await expect(reviewerPage).toHaveURL(/\/admin$/);
    await reviewerPage.goto(
      `/admin/verification?student=${student.id}&item=${projectId}&itemKind=project`,
    );
    await reviewerPage.getByLabel("Mentor rating", { exact: true }).fill("4");
    await reviewerPage.getByLabel("Live link works").check();
    await reviewerPage.getByRole("button", { name: "Verify", exact: true }).click();
    await expect(
      reviewerPage.getByRole("status").filter({ hasText: "Decision saved" }),
    ).toBeVisible();
    await recomputeStudent(student.id, "2026-12-02", db, false);
    await recomputeRanks(db);
    const [verifiedScore] = await db
      .select({ total: schema.readinessScoreCurrent.total })
      .from(schema.readinessScoreCurrent)
      .where(eq(schema.readinessScoreCurrent.studentId, student.id));
    expect(Number(verifiedScore?.total)).toBeGreaterThan(Number(firstScore.total));
    await studentPage.goto("/app");
    await expect(studentPage.getByRole("img", { name: /Readiness score:/ })).toHaveAttribute(
      "aria-label",
      new RegExp(`Readiness score: ${verifiedScore?.total}`),
    );
    await createSnapshot(secondLabel);
    const [first, second] = await Promise.all(
      [firstLabel, secondLabel].map(async (label) => {
        const [row] = await db
          .select()
          .from(schema.readinessSnapshot)
          .where(eq(schema.readinessSnapshot.label, label));
        if (!row) throw new Error("Snapshot not found");
        return row;
      }),
    );
    await page.getByLabel("Earlier").selectOption(first!.id);
    await page.getByLabel("Later").selectOption(second!.id);
    await page.getByRole("button", { name: "Compare" }).click();
    await expect(
      page.getByRole("heading", { name: "Category movements", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Category movement matrix" }).getByRole("table"),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Campus average change" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Batch average change" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Campus category movements" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Batch category movements" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Export filtered CSV" })).toHaveAttribute(
      "href",
      /snapshot\.csv\?/,
    );
    const csv = await page.request.get(`/api/v1/exports/snapshot.csv?snapshotId=${second!.id}`);
    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain("DEMO Snapshot Student");
    expect(await seriousAxeViolations(page)).toEqual([]);
    await page.goto("/hq/readiness/snapshots?snapshotId=invalid");
    await expect(page.getByRole("heading", { name: "Quarterly snapshots" })).toBeVisible();
    await studentPage.goto("/app");
    await expect(
      studentPage.getByText(`Change since ${secondLabel}:`, { exact: false }),
    ).toBeVisible();
    await studentPage.goto("/app/me/readiness");
    const timeline = studentPage.getByRole("region", { name: "Snapshot timeline" });
    await expect(timeline.locator("summary").filter({ hasText: secondLabel })).toBeVisible();
    await expect(timeline.locator("summary").filter({ hasText: firstLabel })).toBeVisible();
    await expect(timeline.locator("summary").filter({ hasText: secondLabel })).toContainText("+", {
      timeout: 5000,
    });
    expect((await studentPage.content()).includes("msotRank")).toBe(false);
    expect(await seriousAxeViolations(studentPage)).toEqual([]);
    expect(
      await studentPage.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    ).toBe(false);
  } finally {
    await studentContext.close();
    await reviewerContext.close();
    for (const label of [firstLabel, secondLabel]) {
      const [snapshot] = await db
        .select({ id: schema.readinessSnapshot.id })
        .from(schema.readinessSnapshot)
        .where(eq(schema.readinessSnapshot.label, label));
      if (snapshot) {
        await db.execute(
          sql`DELETE FROM pgboss.job WHERE name = 'readiness.snapshot' AND data->>'snapshotId' = ${snapshot.id}`,
        );
        await db
          .delete(schema.readinessSnapshotRow)
          .where(eq(schema.readinessSnapshotRow.snapshotId, snapshot.id));
        await db
          .delete(schema.readinessSnapshot)
          .where(eq(schema.readinessSnapshot.id, snapshot.id));
      }
    }
    await db
      .delete(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorUserId, hq.userId),
          eq(schema.auditLog.entityType, "readiness_snapshot"),
        ),
      );
    await db
      .delete(schema.readinessScoreCurrent)
      .where(eq(schema.readinessScoreCurrent.studentId, student.id));
    if (projectId) {
      await db.delete(schema.workReview).where(eq(schema.workReview.workItemId, projectId));
      await db.delete(schema.project).where(eq(schema.project.workItemId, projectId));
      await db.delete(schema.workItem).where(eq(schema.workItem.id, projectId));
    }
    await db.delete(schema.semesterResult).where(eq(schema.semesterResult.studentId, student.id));
    await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, student.id));
    await db.transaction(async (tx) => {
      const accounts = await tx
        .select({ id: schema.externalAccount.id })
        .from(schema.externalAccount)
        .where(eq(schema.externalAccount.studentId, student.id))
        .for("update");
      if (accounts.length) {
        const ids = accounts.map((account) => account.id);
        await tx
          .delete(schema.platformSyncState)
          .where(inArray(schema.platformSyncState.externalAccountId, ids));
        await tx
          .delete(schema.codeforcesCursor)
          .where(inArray(schema.codeforcesCursor.externalAccountId, ids));
        await tx.delete(schema.externalAccount).where(inArray(schema.externalAccount.id, ids));
      }
    });
    await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, student.id));
    await db.delete(schema.student).where(eq(schema.student.id, student.id));
    await removeUser(db, member.userId);
    await removeUser(db, reviewer.userId);
    await removeUser(db, hq.userId);
    await pool.end();
  }
});
