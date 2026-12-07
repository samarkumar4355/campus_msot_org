import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, seriousAxeViolations, signIn } from "./support/hq";
import { clearStudentPlatformData } from "./support/platform-cleanup";

test("student opportunities: campus visibility, filters, bookmark, safe apply and mobile layout", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const user = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.opp.student.${tag}@students.mirai.test`,
    name: "DEMO Opportunity Student",
  });
  const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "ghaziabad"));
  const [jaipur] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "jaipur"));
  if (!campus || !jaipur) throw new Error("DEMO campuses missing");
  const [batch] = await db
    .select()
    .from(schema.batch)
    .where(eq(schema.batch.campusId, campus.id))
    .limit(1);
  if (!batch) throw new Error("DEMO batch missing");
  const [student] = await db
    .insert(schema.student)
    .values({
      userId: user.userId,
      campusId: campus.id,
      fullName: "DEMO Opportunity Student",
      officialEmail: user.email,
      rollNo: `DEMO-OPP-${tag}`,
      status: "active",
      activatedAt: new Date(),
    })
    .returning();
  if (!student) throw new Error("Student insert failed");
  try {
    await db.insert(schema.studentProfile).values({
      studentId: student.id,
      githubUrl: `https://github.com/demo-opp-${tag}`,
      linkedinUrl: `https://www.linkedin.com/in/demo-opp-${tag}`,
      resumeUrl: `https://drive.google.com/file/d/demo-opp-${tag}/view`,
      profileCompletedAt: new Date(),
    });
    await db.insert(schema.externalAccount).values([
      {
        studentId: student.id,
        platform: "github",
        handle: `demo-opp-${tag}`,
        handleNormalized: `demo-opp-${tag}`,
        profileUrl: `https://github.com/demo-opp-${tag}`,
        active: true,
      },
      {
        studentId: student.id,
        platform: "leetcode",
        handle: `demo-opp-${tag}`,
        handleNormalized: `demo-opp-${tag}`,
        profileUrl: `https://leetcode.com/u/demo-opp-${tag}/`,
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
    const common = {
      category: "hackathon" as const,
      organiser: "DEMO Lab",
      descriptionMd: "Synthetic opportunity for acceptance testing.",
      applyUrl: "https://example.test/apply",
      deadlineTz: "Asia/Kolkata",
      ownerScope: "global" as const,
      publishStatus: "published" as const,
      createdBy: user.userId,
      updatedBy: user.userId,
      deadlineAt: new Date(Date.now() + 5 * 86400000),
    };
    const [visible] = await db
      .insert(schema.opportunity)
      .values({
        ...common,
        title: `DEMO Quantum ${tag}`,
        targetsAll: true,
        eligYears: [2],
        skills: ["Python"],
        mode: "remote",
        isPaid: true,
        compMin: "15000",
        compMax: "25000",
        currency: "INR",
        compPeriod: "month",
      })
      .returning();
    const hidden = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schema.opportunity)
        .values({ ...common, title: `DEMO Jaipur ${tag}`, targetsAll: false })
        .returning();
      if (!row) throw new Error("Listing insert failed");
      await tx
        .insert(schema.opportunityTargetCampus)
        .values({ opportunityId: row.id, campusId: jaipur.id });
      return row;
    });
    if (!visible || !hidden) throw new Error("Listing insert failed");
    await page.goto("/app/opportunities");
    await expect(page).toHaveURL(/\/login/);
    await signIn(page, user);
    await expect(page).toHaveURL(/\/app$/);
    await page.goto("/app/opportunities/hackathons");
    await expect(page.getByRole("heading", { name: "Opportunities" })).toBeVisible();
    await expect(page.getByRole("link", { name: `DEMO Quantum ${tag}` })).toBeVisible();
    await expect(
      page
        .getByRole("article")
        .filter({ has: page.getByRole("link", { name: `DEMO Quantum ${tag}` }) })
        .getByText("₹15k–25k / month"),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: `DEMO Jaipur ${tag}` })).toHaveCount(0);
    await page.goto(`/app/opportunities/item/${hidden.id}`);
    await expect(page.getByRole("heading", { name: /not found/i })).toBeVisible();
    await page.goto(`/app/opportunities/item/${visible.id}`);
    await expect(page.getByText("Added by Mirai HQ")).toBeVisible();
    const apply = page.getByRole("link", { name: /Apply/ });
    await expect(apply).toHaveAttribute("href", "https://example.test/apply");
    await expect(apply).toHaveAttribute("rel", /noopener noreferrer/);
    await page.context().route("https://example.test/apply", async (route) => {
      await route.fulfill({ status: 200, contentType: "text/html", body: "DEMO application" });
    });
    const [applyTab] = await Promise.all([page.waitForEvent("popup"), apply.click()]);
    await expect(applyTab).toHaveURL("https://example.test/apply");
    await applyTab.close();
    const exportResponse = await page.request.get("/api/v1/exports/opportunities.csv");
    expect(exportResponse.status()).toBe(403);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("button", { name: /Saved/ })).toBeVisible();
    await page.goto("/app/opportunities/saved");
    await expect(page.getByRole("link", { name: `DEMO Quantum ${tag}` })).toBeVisible();
    await page.goto("/app/opportunities");
    await page.getByText("Filters", { exact: true }).click();
    await page.getByLabel("Keyword").fill(`Quantum ${tag}`);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page.getByRole("link", { name: `DEMO Quantum ${tag}` })).toBeVisible();
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
    ).toBe(false);
  } finally {
    await db.delete(schema.opportunity).where(eq(schema.opportunity.createdBy, user.userId));
    await clearStudentPlatformData(db, student.id);
    await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, student.id));
    await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, student.id));
    await db.delete(schema.student).where(eq(schema.student.id, student.id));
    await removeUser(db, user.userId);
    await pool.end();
  }
});
