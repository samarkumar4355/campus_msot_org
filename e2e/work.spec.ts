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
  waitForMailText,
  type ProvisionedUser,
} from "./support/hq";

test("My Work: links-only forms, lifecycle, correction and owner isolation", async ({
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
    await page.getByRole("button", { name: "Submit for review" }).click();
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
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(page.getByTestId("work-status")).toHaveText("In review");
    const projectId = new URL(page.url()).pathname.split("/").at(-1)!;
    const [savedProject] = await db
      .select()
      .from(schema.project)
      .where(eq(schema.project.workItemId, projectId));
    expect(savedProject?.repoUrl).toBeNull();
    expect(savedProject?.liveUrl).toBe("https://demo.example.test/app");
    await expect(page.getByRole("link", { name: /^Live URL \(/ })).toHaveAttribute(
      "rel",
      "noopener noreferrer nofollow ugc",
    );
    await page.getByLabel(/^Title/).fill(`DEMO edited project ${tag}`);
    await page.getByRole("button", { name: "Save and resubmit" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`DEMO edited project ${tag}`);
    await page.getByRole("button", { name: "Withdraw", exact: true }).click();
    await expect(page.getByTestId("work-status")).toHaveText("Draft");
    await page.getByRole("button", { name: "Submit for review", exact: true }).click();
    await expect(page.getByTestId("work-status")).toHaveText("In review");
    const review = async (
      id: string,
      decision: "Verify" | "Reject",
      reason = "DEMO explain the deployment",
    ) => {
      await reviewPage.goto(
        "/admin/verification?student=" + studentIds[0] + "&item=" + id + "&itemKind=project",
      );
      await expect(
        reviewPage.getByRole("heading", { name: "Verification queue", exact: true }),
      ).toBeVisible();
      await expect(reviewPage.locator('input[type="file"]')).toHaveCount(0);
      await expect(reviewPage.getByRole("link", { name: /demo.example.test/ })).toHaveAttribute(
        "target",
        "_blank",
      );
      await reviewPage.screenshot({
        path: testInfo.outputPath("verification.png"),
        fullPage: true,
      });
      if (decision === "Verify") {
        await reviewPage.getByLabel("Mentor rating", { exact: true }).fill("4");
        await reviewPage.getByLabel("Live link works").check();
        await reviewPage.getByRole("button", { name: "Preview impact" }).click();
        await expect(
          reviewPage.getByRole("status").filter({ hasText: "Readiness impact if verified" }),
        ).toContainText("Projects & GitHub");
        await expect(reviewPage.getByLabel("Mentor rating", { exact: true })).toHaveValue("4");
        await expect(reviewPage.getByLabel("Live link works")).toBeChecked();
      } else {
        await reviewPage.getByRole("button", { name: "Reject", exact: true }).click();
        await expect(
          reviewPage.getByRole("alert").filter({ hasText: "A rejection reason is required" }),
        ).toBeVisible();
        await expect(reviewPage.getByRole("button", { name: "Reject", exact: true })).toBeEnabled();
        await reviewPage.getByLabel("Student-visible reason").fill(reason);
      }
      await reviewPage.getByLabel("Private note", { exact: true }).fill("DEMO STAFF ONLY");
      await reviewPage.getByRole("button", { name: decision, exact: true }).click();
      await expect(
        reviewPage.getByRole("status").filter({ hasText: "Decision saved" }),
      ).toBeVisible();
      expect(
        await reviewPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      ).toBe(true);
    };
    await review(projectId, "Reject");
    await page.reload();
    await expect(page.getByTestId("work-status")).toHaveText("Needs fixing");
    await expect(page.getByText("DEMO explain the deployment", { exact: true })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("DEMO STAFF ONLY");
    await page.getByLabel(/^Full description/).fill("DEMO deployment explanation");
    await page.getByRole("button", { name: "Save and resubmit" }).click();
    await expect(page.getByTestId("work-status")).toHaveText("In review");
    await review(projectId, "Verify");
    await page.reload();
    await expect(page.getByTestId("work-status")).toHaveText("Verified");
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Request correction", exact: true }).click();
    await page.getByLabel(/^Title/).fill(`DEMO correction ${tag}`);
    await page.getByRole("button", { name: "Submit correction" }).click();
    await expect(page.getByTestId("work-status")).toHaveText("Correction in review");
    const correctionId = new URL(page.url()).pathname.split("/").at(-1)!;
    expect(correctionId).not.toBe(projectId);
    expect(
      (await db.select().from(schema.workItem).where(eq(schema.workItem.id, projectId)))[0]?.status,
    ).toBe("verified");
    await review(correctionId, "Reject", "DEMO correction needs evidence");
    await page.reload();
    await expect(page.getByTestId("work-status")).toHaveText("Needs fixing");
    await expect(page.getByText("DEMO correction needs evidence", { exact: true })).toBeVisible();
    expect(
      (await db.select().from(schema.workItem).where(eq(schema.workItem.id, projectId)))[0]
        ?.archivedAt,
    ).toBeNull();
    await page.getByLabel(/^Full description/).fill("DEMO corrected evidence");
    await page.getByRole("button", { name: "Save and resubmit" }).click();
    await expect(page.getByTestId("work-status")).toHaveText("In review");
    await review(correctionId, "Verify");
    await page.reload();
    await expect(page.getByTestId("work-status")).toHaveText("Verified");
    expect(
      (await db.select().from(schema.workItem).where(eq(schema.workItem.id, projectId)))[0]
        ?.archivedAt,
    ).not.toBeNull();
    await expect(page.getByRole("button", { name: "Save and resubmit" })).toHaveCount(0);
    await page.goto("/app/notifications");
    await expect(
      page.getByText("Correction verified: DEMO correction " + tag, { exact: true }),
    ).toBeVisible();
    await expect(page.locator("body")).not.toContainText("DEMO STAFF ONLY");
    const mail = await waitForMailText(owner.email, "Correction verified: DEMO correction " + tag);
    expect(mail).toContain(correctionId);
    expect(mail).not.toContain("DEMO STAFF ONLY");
    await page.getByRole("button", { name: "Mark as read" }).first().click();
    await expect(page.getByText(/· Read$/).first()).toBeVisible();
    await reviewPage.goto("/admin/students/" + studentIds[0] + "?tab=work");
    await expect(reviewPage.getByRole("tab", { name: "Work", exact: true })).toHaveAttribute(
      "data-state",
      "active",
    );
    await expect(
      reviewPage.getByRole("link", { name: "DEMO correction " + tag, exact: true }),
    ).toBeVisible();
    await expect(reviewPage.getByRole("tab", { name: "Achievements", exact: true })).toBeVisible();
    await expect(reviewPage.getByRole("tab", { name: "Certificates", exact: true })).toBeVisible();
    await page.goto("/app/me/work/" + correctionId);
    await page.getByRole("link", { name: "Request correction", exact: true }).click();
    await page.getByRole("button", { name: "Submit correction", exact: true }).click();
    await expect(page.getByTestId("work-status")).toHaveText("Correction in review");
    const deletedCorrectionId = new URL(page.url()).pathname.split("/").at(-1)!;
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const deleteCorrection = page.getByRole("button", { name: "Delete", exact: true });
    await deleteCorrection.focus();
    await expect(deleteCorrection).toBeFocused();
    await deleteCorrection.press("Enter");
    await page.getByRole("button", { name: "Confirm delete", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Submission deleted." })).toBeVisible();
    expect(
      (
        await db.select().from(schema.workItem).where(eq(schema.workItem.id, deletedCorrectionId))
      )[0]?.deletedAt,
    ).not.toBeNull();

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
        selects: { level: "college", result: "finalist", projectWorkItemId: correctionId },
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
    await expect(page.getByRole("heading", { name: "Verified (1)", exact: true })).toBeVisible();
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
        await page.getByRole("button", { name: "Submit for review", exact: true }).click();
        await expect(page.getByTestId("work-status")).toHaveText("In review");
      }
      if (["certificate", "hackathon", "oss_program"].includes(kind)) {
        await reviewPage.goto("/admin/verification?item=" + item.id + "&itemKind=" + kind);
        if (kind === "certificate") await reviewPage.getByLabel("Verification URL checked").check();
        if (kind === "hackathon") {
          await expect(
            reviewPage.locator("dl").getByText("DEMO correction " + tag, { exact: true }),
          ).toBeVisible();
          await reviewPage.getByLabel("Confirmed level").selectOption("national");
          await reviewPage.getByLabel("Confirmed result").selectOption("winner");
        }
        if (kind === "oss_program")
          await reviewPage.getByLabel("Student-visible reason").fill("DEMO missing program proof");
        await reviewPage
          .getByRole("button", { name: kind === "oss_program" ? "Reject" : "Verify", exact: true })
          .click();
        await expect(
          reviewPage.getByRole("status").filter({ hasText: "Decision saved" }),
        ).toBeVisible();
        await page.reload();
        await expect(page.getByTestId("work-status")).toHaveText(
          kind === "oss_program" ? "Needs fixing" : "Verified",
        );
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
    for (const hiddenId of [peerItem.id, deletedCorrectionId]) {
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
    const [otherCampus] = await db
      .select()
      .from(schema.campus)
      .where(eq(schema.campus.slug, "jaipur"));
    if (!otherCampus) throw new Error("Expected second seeded campus");
    const tamperedQueue = await reviewPage.goto("/admin/verification?campusId=" + otherCampus.id);
    expect([200, 404]).toContain(tamperedQueue?.status());
    await expect(
      reviewPage.getByRole("heading", { name: "Page not found", exact: true }),
    ).toBeVisible();
    await expect(
      reviewPage.locator('meta[name="robots"][content*="noindex"]').first(),
    ).toBeAttached();
    expect(await tamperedQueue!.text()).not.toContain("DEMO correction " + tag);
    const csv = await reviewPage.request.get(
      "/api/v1/exports/verification.csv?status=all&student=" + studentIds[0],
    );
    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain("DEMO correction " + tag);
    expect(await csv.text()).not.toContain("DEMO STAFF ONLY");
    await db.insert(schema.roleAssignment).values({
      userId: owner.userId,
      role: "campus_admin",
      campusId: campus.id,
      title: "president",
    });
    await page.goto("/admin/verification?item=" + correctionId + "&itemKind=project");
    await expect(page.getByText("You cannot review your own submission.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Verify", exact: true })).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("DEMO STAFF ONLY");
    const anonymous = await browser.newContext();
    const guest = await anonymous.newPage();
    await guest.goto("/admin/verification");
    await expect(guest).toHaveURL(/\/login\?next=/);
    await anonymous.close();
    const hqContext = await browser.newContext(contextOptions);
    try {
      const hqPage = await hqContext.newPage();
      users.push(await signInSuperAdmin(hqPage, db, env.BETTER_AUTH_SECRET!, tag));
      await hqPage.goto("/hq/verification?status=all&student=" + studentIds[0]);
      await expect(
        hqPage.getByRole("link", { name: "DEMO correction " + tag, exact: true }),
      ).toBeVisible();
      await hqPage.getByLabel("Campus filter").selectOption(otherCampus.id);
      await expect(hqPage).toHaveURL(/\/hq\/verification$/);
      await expect(hqPage.getByLabel("Campus filter")).toHaveValue(otherCampus.id);
      await expect(
        hqPage
          .getByLabel("Student", { exact: true })
          .locator('option[value="' + studentIds[0] + '"]'),
      ).toHaveCount(0);
      await hqPage.getByLabel("Campus filter").selectOption(campus.id);
      await expect(hqPage.getByLabel("Campus filter")).toHaveValue(campus.id);
      await hqPage.goto("/hq/students/" + studentIds[0] + "?tab=certificates");
      await expect(hqPage.getByRole("tab", { name: "Certificates", exact: true })).toHaveAttribute(
        "data-state",
        "active",
      );
      await expect(
        hqPage.getByRole("link", { name: "DEMO edited certificate " + tag, exact: true }),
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
