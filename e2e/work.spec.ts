import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  signIn,
  signInSuperAdmin,
  type ProvisionedUser,
} from "./support/hq";

test("My Work: links-only forms, publish without approval, edit and owner isolation", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(240000);
  page.setDefaultTimeout(15000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const users: ProvisionedUser[] = [];
  const studentIds: string[] = [];
  const contextOptions = {
    viewport:
      testInfo.project.name === "mobile-390"
        ? { width: 390, height: 844 }
        : { width: 1280, height: 720 },
    isMobile: testInfo.project.name === "mobile-390",
    hasTouch: testInfo.project.name === "mobile-390",
  };
  const reviewerContext = await browser.newContext(contextOptions);
  const reviewPage = await reviewerContext.newPage();
  try {
    const [campus] = await db
      .select()
      .from(schema.campus)
      .where(eq(schema.campus.slug, "ghaziabad"));
    if (!campus) throw new Error("Expected seeded campus");
    const [batch] = await db
      .select()
      .from(schema.batch)
      .where(eq(schema.batch.campusId, campus.id));
    if (!batch) throw new Error("Expected seeded batch");
    for (const label of ["owner", "peer"]) {
      const user = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
        email: `demo.work.${label}.${tag}@students.mirai.test`,
        name: `DEMO work ${label}`,
      });
      users.push(user);
      const [student] = await db
        .insert(schema.student)
        .values({
          userId: user.userId,
          campusId: campus.id,
          rollNo: `DEMO-W-${label}-${tag}`,
          fullName: `DEMO Work ${label}`,
          officialEmail: user.email,
          status: "active",
          activatedAt: new Date(),
        })
        .returning();
      if (!student) throw new Error("Expected DEMO student");
      studentIds.push(student.id);
      await db.insert(schema.studentProfile).values({
        studentId: student.id,
        bio: "DEMO work fixture",
        githubUrl: "https://github.com/demo-work",
        linkedinUrl: "https://linkedin.com/in/demo-work",
        resumeUrl: "https://example.test/resume",
        profileCompletedAt: new Date(),
      });
      await db.insert(schema.enrolment).values({
        studentId: student.id,
        batchId: batch.id,
        startsOn: "2026-07-01",
        isActive: true,
        reason: "admission",
      });
    }
    for (const [index, studentId] of studentIds.entries()) {
      await db.insert(schema.externalAccount).values({
        studentId,
        platform: "leetcode",
        handle: `demo-work-${index}-${tag}`,
        handleNormalized: `demo-work-${index}-${tag}`,
        profileUrl: `https://leetcode.com/u/demo-work-${index}-${tag}/`,
      });
    }
    const owner = users[0]!;
    const reviewerUser = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
      email: `demo.work.review.${tag}@staff.mirai.test`,
    });
    users.push(reviewerUser);
    const grantId = randomUUID();
    await db.insert(schema.roleAssignment).values({
      id: grantId,
      userId: reviewerUser.userId,
      role: "campus_admin",
      campusId: campus.id,
      title: "campus_manager",
    });
    await signIn(reviewPage, reviewerUser);
    await signIn(page, owner);
    await page.waitForURL(/\/app$/);
    await page.goto("/app/me/work");
    await expect(page.getByRole("heading", { name: "No work here yet" })).toBeVisible();
    await page.getByRole("link", { name: "Add work", exact: true }).click();
    await page.getByLabel(/^Title/).fill(`DEMO project ${tag}`);
    await page.getByLabel(/^Short description/).fill("DEMO short description");
    await page.getByLabel(/^Full description/).fill("DEMO complete description");
    await page.getByLabel(/^Category/).selectOption("personal");
    await page.getByLabel(/^Your role/).fill("Developer");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Please correct" })).toContainText(
      "Live URL",
    );
    await expect(page.getByLabel(/^Category/)).toHaveValue("personal");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    expect(
      (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      ),
    ).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("work-form.png"), fullPage: true });
    expect(
      await db.select().from(schema.workItem).where(eq(schema.workItem.studentId, studentIds[0]!)),
    ).toHaveLength(0);
    await page.getByLabel(/^Live URL/).fill("https://demo.example.test/app?utm_source=demo");
    await expect(page.getByLabel(/^Repository URL/)).toHaveValue("");
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    // No approval step: publishing makes the work count straight away.
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByTestId("work-status")).toHaveText("Published");
    const projectId = new URL(page.url()).pathname.split("/").at(-1)!;
    const [savedProject] = await db
      .select()
      .from(schema.project)
      .where(eq(schema.project.workItemId, projectId));
    expect(savedProject?.repoUrl).toBeNull();
    expect(savedProject?.liveUrl).toBe("https://demo.example.test/app");
    const [savedItem] = await db
      .select()
      .from(schema.workItem)
      .where(eq(schema.workItem.id, projectId));
    expect(savedItem?.status).toBe("verified");
    expect(savedItem?.verifiedAt).not.toBeNull();
    await expect(page.getByRole("link", { name: /^Live URL \(/ })).toHaveAttribute(
      "rel",
      "noopener noreferrer nofollow ugc",
    );
    await page.getByLabel(/^Title/).fill(`DEMO edited project ${tag}`);
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`DEMO edited project ${tag}`);
    await expect(page.getByTestId("work-status")).toHaveText("Published");
    await page.getByRole("button", { name: "Unpublish (move to drafts)", exact: true }).click();
    await expect(page.getByTestId("work-status")).toHaveText("Draft");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByTestId("work-status")).toHaveText("Published");
    // The campus manager sees the published work on the student record; nothing to approve.
    await reviewPage.goto("/admin/students/" + studentIds[0] + "?tab=work");
    await expect(reviewPage.getByRole("tab", { name: "Work", exact: true })).toHaveAttribute(
      "data-state",
      "active",
    );
    await expect(reviewPage.getByText(`DEMO edited project ${tag}`, { exact: true })).toBeVisible();
    await expect(reviewPage.getByRole("tab", { name: "Achievements", exact: true })).toBeVisible();
    await expect(reviewPage.getByRole("tab", { name: "Certificates", exact: true })).toBeVisible();

    const cases: readonly {
      kind: string;
      fields: Readonly<Record<string, string>>;
      selects?: Readonly<Record<string, string>>;
    }[] = [
      {
        kind: "achievement",
        fields: {
          description: "DEMO achievement",
          issuer: "DEMO issuer",
          eventName: "DEMO event",
          achievedOn: "2026-11-01",
          resultRank: "First",
          category: "Academic",
          proofUrl: "https://example.test/achievement",
        },
      },
      {
        kind: "certificate",
        fields: {
          issuer: "DEMO issuer",
          area: "Computing",
          issuedOn: "2026-11-01",
          verificationUrl: "https://example.test/verify",
        },
      },
      {
        kind: "hackathon",
        fields: {
          eventName: "DEMO event",
          organiser: "DEMO organiser",
          eventDate: "2026-11-01",
          proofUrl: "https://example.test/hackathon",
        },
        selects: { level: "college", result: "finalist", projectWorkItemId: projectId },
      },
      {
        kind: "oss_evidence",
        fields: { prUrl: "https://github.com/demo/repo/pull/1" },
        selects: { forge: "github" },
      },
      {
        kind: "oss_program",
        fields: { year: "2026", org: "DEMO org", proofUrl: "https://example.test/program" },
        selects: { program: "gsoc" },
      },
    ];
    for (const sample of cases) {
      await page.goto(`/app/me/work/new?kind=${sample.kind}`);
      await expect(page.locator('input[type="file"]')).toHaveCount(0);
      await page.locator('main [name="title"]').fill(`DEMO ${sample.kind} ${tag}`);
      for (const [key, value] of Object.entries(sample.fields))
        await page.locator(`main [name="${key}"]`).fill(value);
      for (const [key, value] of Object.entries(sample.selects ?? {}))
        await page.locator(`main [name="${key}"]`).selectOption(value);
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await expect(page.getByTestId("work-status")).toHaveText("Draft");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      ).toBe(true);
    }
    await page.goto("/app/me/work");
    await expect(page.getByRole("heading", { name: "Published (1)", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Drafts (5)", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Certificate (1)", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Drafts (1)", exact: true })).toBeVisible();
    await expect(
      page.getByRole("link", { name: `DEMO edited project ${tag}`, exact: true }),
    ).toHaveCount(0);
    expect(
      (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      ),
    ).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath("my-work.png"), fullPage: true });
    const ownItems = await db
      .select()
      .from(schema.workItem)
      .where(eq(schema.workItem.studentId, studentIds[0]!));
    for (const kind of ["certificate", "hackathon", "achievement", "oss_evidence", "oss_program"]) {
      const item = ownItems.find((row) => row.kind === kind && row.status === "draft");
      if (!item) throw new Error("Expected DEMO kind " + kind);
      await page.goto("/app/me/work/" + item.id);
      if (kind === "certificate") {
        await page.getByLabel(/^Title/).fill("DEMO edited certificate " + tag);
        await page.getByRole("button", { name: "Save draft", exact: true }).click();
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          "DEMO edited certificate " + tag,
        );
      }
      if (kind !== "achievement") {
        await page.getByRole("button", { name: "Publish", exact: true }).click();
        await expect(page.getByTestId("work-status")).toHaveText("Published");
      }
      if (!["certificate", "hackathon"].includes(kind)) {
        await page.getByRole("button", { name: "Delete", exact: true }).click();
        await page.getByRole("button", { name: "Confirm delete", exact: true }).click();
        await expect(
          page.getByRole("status").filter({ hasText: "Submission deleted." }),
        ).toBeVisible();
      }
    }
    const [peerItem] = await db
      .insert(schema.workItem)
      .values({
        studentId: studentIds[1]!,
        campusId: campus.id,
        kind: "oss_evidence",
        title: "DEMO hidden peer submission",
        status: "verified",
      })
      .returning();
    if (!peerItem) throw new Error("Missing DEMO peer item");
    await db.insert(schema.ossEvidence).values({
      workItemId: peerItem.id,
      forge: "github",
      prUrl: "https://github.com/demo/repo/pull/2",
    });
    for (const hiddenId of [peerItem.id]) {
      const response = await page.goto(`/app/me/work/${hiddenId}`);
      expect([200, 404]).toContain(response?.status());
      await expect(
        page.getByRole("heading", { name: "Page not found", exact: true }),
      ).toBeVisible();
      await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
      await expect(page.locator("body")).not.toContainText(peerItem.title);
      expect(await response!.text()).not.toContain(peerItem.title);
    }
    expect((await page.request.get("/api/uploads")).status()).toBe(404);
    expect(
      (
        await page.request.post("/api/uploads", {
          headers: { origin: new URL(page.url()).origin },
          multipart: {
            file: { name: "demo.txt", mimeType: "text/plain", buffer: Buffer.from("DEMO") },
          },
        })
      ).status(),
    ).toBe(400);
    const anonymous = await browser.newContext();
    const guest = await anonymous.newPage();
    await guest.goto("/admin/students");
    await expect(guest).toHaveURL(/\/login\?next=/);
    await anonymous.close();
    const hqContext = await browser.newContext(contextOptions);
    try {
      const hqPage = await hqContext.newPage();
      users.push(await signInSuperAdmin(hqPage, db, env.BETTER_AUTH_SECRET!, tag));
      await hqPage.goto("/hq/students/" + studentIds[0] + "?tab=certificates");
      await expect(hqPage.getByRole("tab", { name: "Certificates", exact: true })).toHaveAttribute(
        "data-state",
        "active",
      );
      await expect(
        hqPage.getByText("DEMO edited certificate " + tag, { exact: true }),
      ).toBeVisible();
    } finally {
      await hqContext.close();
    }
  } finally {
    await reviewerContext.close();
    for (const id of studentIds) {
      const ids = (
        await db.select().from(schema.workItem).where(eq(schema.workItem.studentId, id))
      ).map((item) => item.id);
      if (ids.length) {
        await db.delete(schema.workReview).where(inArray(schema.workReview.workItemId, ids));
        for (const table of [
          schema.hackathonEntry,
          schema.ossEvidence,
          schema.ossProgram,
          schema.achievement,
          schema.certificate,
          schema.project,
        ])
          await db.delete(table).where(inArray(table.workItemId, ids));
        await db.delete(schema.workItem).where(inArray(schema.workItem.id, ids));
      }
      await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, id));
      await db.delete(schema.externalAccount).where(eq(schema.externalAccount.studentId, id));
      await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, id));
      await db.delete(schema.student).where(eq(schema.student.id, id));
    }
    for (const user of users) await removeUser(db, user.userId);
    await pool.end();
  }
});
