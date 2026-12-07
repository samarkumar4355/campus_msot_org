/**
 * Prompts 9.3 / 9.4 (A5 trace) E2E: a campus admin uploads a 60-row DEMO roster with 3 bad rows →
 * reviews the preview (counts, two pages, rejected rows with reasons; nothing written yet) →
 * confirms with activation emails → 57 students exist with an active enrolment → the report CSV
 * downloads → one DEMO student opens the emailed link and activates. Desktop and 390 px.
 */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";
import { and, eq, inArray, like } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  waitForMailText,
} from "./support/hq";

const STUDENT_PASSWORD = "import-e2e-passphrase-2026";

test.describe("Student CSV import (Prompts 9.3, 9.4)", () => {
  test("campus admin: 60-row upload → preview → confirm with emails → report → a student activates", async ({
    page,
  }, testInfo) => {
    test.setTimeout(180_000);
    const { db, pool, env } = openOwnerDb();
    const suffix = randomUUID().slice(0, 6).toUpperCase();
    const tag = `${testInfo.project.name.replace(/[^a-z0-9]/gi, "").toUpperCase()}-${suffix}`;
    const rollPrefix = `DEMO-IMP-${tag}-`;
    const roll = (n: number) => `${rollPrefix}${String(n).padStart(2, "0")}`;
    const email = (n: number) => `e2e.imp.${n}.${tag}@students.mirai.test`.toLowerCase();

    const [ghaziabad] = await db
      .select({ id: schema.campus.id })
      .from(schema.campus)
      .where(eq(schema.campus.slug, "ghaziabad"));
    if (!ghaziabad) throw new Error("Expected the seeded ghaziabad campus.");
    await db
      .insert(schema.allowedEmailDomain)
      .values({ domain: "students.mirai.test", kind: "student", active: true })
      .onConflictDoNothing();

    const admin = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
      email: `e2e.import.ca.${tag}@staff.mirai.test`.toLowerCase(),
      name: `E2E Import CA ${suffix}`,
    });
    await db.insert(schema.roleAssignment).values({
      id: randomUUID(),
      userId: admin.userId,
      role: "campus_admin",
      campusId: ghaziabad.id,
      title: "campus_manager",
    });

    // 57 valid rows (years 1–2, sections A/B; row 1 has a phone) + 3 bad rows (58–60).
    const lines = ["roll_no,name,email,year,section,phone,track"];
    for (let n = 1; n <= 57; n++) {
      lines.push(
        `${roll(n)},DEMO Import ${n},${email(n)},${(n % 2) + 1},${n % 3 === 0 ? "B" : "A"},${n === 1 ? "9876500001" : ""},${n === 1 ? "Backend" : ""}`,
      );
    }
    lines.push(`${roll(58)},DEMO Bad Domain,bad.${tag.toLowerCase()}@outside.example,1,A,,`);
    lines.push(`${roll(59)},DEMO Bad Year,${email(59)},5,A,,`);
    lines.push(`${roll(60)},DEMO Bad Section,${email(60)},1,Z,,`);
    const csv = lines.join("\n");

    let jobId: string | null = null;
    try {
      await signIn(page, admin);
      await expect(page).toHaveURL(/\/admin$/);
      await page.goto("/admin/students");
      await page.getByRole("link", { name: "Import CSV" }).click();
      await expect(page).toHaveURL(/\/admin\/students\/import$/);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Import students");
      expect(await seriousAxeViolations(page)).toEqual([]);

      await page.getByLabel(/CSV file/).setInputFiles({
        name: "demo-roster.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csv, "utf8"),
      });
      await page.getByRole("button", { name: "Upload and preview" }).click();
      await expect(page).toHaveURL(/\/admin\/imports\/[0-9a-f-]{36}$/);
      jobId = new URL(page.url()).pathname.split("/").pop() ?? null;

      // Preview: counts, two pages of rows, rejected rows with reasons. Nothing is written yet.
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Import preview");
      await expect(page.getByText("Preview ready: not applied yet")).toBeVisible();
      await expect(page.getByRole("link", { name: /New \(57\)/ })).toBeVisible();
      await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
      const notYet = await db
        .select({ id: schema.student.id })
        .from(schema.student)
        .where(like(schema.student.rollNo, `${rollPrefix}%`));
      expect(notYet).toHaveLength(0);
      expect(await seriousAxeViolations(page)).toEqual([]);

      await page.getByRole("link", { name: /Rejected \(3\)/ }).click();
      await expect(page).toHaveURL(/action=reject/);
      await expect(page.getByText(/not on an allowed student domain/)).toBeVisible();
      await expect(page.getByText(/No active batch is mapped to year 5/)).toBeVisible();
      await expect(page.getByText(/Section "Z" does not exist/)).toBeVisible();
      await page.getByRole("link", { name: /All rows \(60\)/ }).click();

      // Confirm with activation emails.
      await page.getByLabel("Send activation emails to new students").check();
      await page.getByRole("button", { name: "Confirm import" }).click();
      await expect(page).toHaveURL(/saved=applied&emails=queued/);
      await expect(page.getByRole("status").filter({ hasText: "Import applied." })).toBeVisible();
      await expect(page.getByText(/Activation emails are queued/)).toBeVisible();
      await expect
        .poll(
          async () => {
            const rows = await db
              .select({ outcome: schema.importJobRow.activationOutcome })
              .from(schema.importJobRow)
              .where(eq(schema.importJobRow.jobId, jobId!));
            return rows.filter((row) => row.outcome === "sent").length;
          },
          { timeout: 90_000 },
        )
        .toBe(57);
      await page.reload();
      await expect(
        page.getByText(
          "Activation emails: 0 queued, 57 sent, 0 failed, 0 rate-limited, 0 skipped.",
        ),
      ).toBeVisible();

      const created = await db
        .select({
          id: schema.student.id,
          rollNo: schema.student.rollNo,
          status: schema.student.status,
          campusId: schema.student.campusId,
          phone: schema.student.phone,
        })
        .from(schema.student)
        .where(like(schema.student.rollNo, `${rollPrefix}%`));
      expect(created).toHaveLength(57);
      expect(created.every((s) => s.status === "invited" && s.campusId === ghaziabad.id)).toBe(
        true,
      );
      const activeEnrolments = await db
        .select({ id: schema.enrolment.id })
        .from(schema.enrolment)
        .where(
          and(
            inArray(
              schema.enrolment.studentId,
              created.map((s) => s.id),
            ),
            eq(schema.enrolment.isActive, true),
          ),
        );
      expect(activeEnrolments).toHaveLength(57);
      expect(created.find((s) => s.rollNo === roll(1))?.phone).toBe("+919876500001");

      // Report CSV: BOM, header, one row per uploaded row.
      const downloadPromise = page.waitForEvent("download");
      await page.getByRole("link", { name: "Download report (CSV)" }).click();
      const download = await downloadPromise;
      const downloadPath = await download.path();
      const bytes = await readFile(downloadPath);
      expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const reportLines = bytes.subarray(3).toString("utf8").trim().split("\n");
      expect(reportLines[0]).toBe(
        "row_no,roll_no,planned_action,outcome,changes,errors,activation_email",
      );
      expect(reportLines).toHaveLength(2 + 60);
      expect(reportLines.join("\n")).toContain(`${roll(1)},create,created`);
      expect(reportLines.filter((l) => l.includes(",reject,rejected,"))).toHaveLength(3);

      // A DEMO student activates from the emailed link (Phase 6 flow).
      const mail = await waitForMailText(email(2), "Activate your Campus MSOT student account");
      const link = mail.match(/https?:\/\/\S+\/activate\/verify\?token=\S+/)?.[0];
      expect(link).toBeTruthy();
      const verifyUrl = new URL(link!);
      await page.context().clearCookies();
      await page.goto(`${verifyUrl.pathname}${verifyUrl.search}`);
      await page.getByLabel(/^Roll number/).fill(roll(2).toLowerCase());
      await page.getByLabel(/^Password/).fill(STUDENT_PASSWORD);
      await page.getByLabel(/^Confirm password/).fill(STUDENT_PASSWORD);
      await page.getByRole("button", { name: "Activate account" }).click();
      await expect(page).toHaveURL(/\/app\/onboarding$/);
      const [activated] = await db
        .select({ status: schema.student.status, userId: schema.student.userId })
        .from(schema.student)
        .where(eq(schema.student.rollNo, roll(2)));
      expect(activated?.status).toBe("active");
      expect(activated?.userId).toBeTruthy();
    } finally {
      const rows = await db
        .select({ id: schema.student.id, userId: schema.student.userId })
        .from(schema.student)
        .where(like(schema.student.rollNo, `${rollPrefix}%`));
      const ids = rows.map((r) => r.id);
      const userIds = rows.map((r) => r.userId).filter((u): u is string => Boolean(u));
      if (jobId) await db.delete(schema.importJob).where(eq(schema.importJob.id, jobId));
      if (ids.length > 0) {
        await db
          .delete(schema.activationToken)
          .where(inArray(schema.activationToken.studentId, ids));
        await db.delete(schema.enrolment).where(inArray(schema.enrolment.studentId, ids));
        await db.delete(schema.studentProfile).where(inArray(schema.studentProfile.studentId, ids));
        await db.delete(schema.student).where(inArray(schema.student.id, ids));
      }
      if (userIds.length > 0) {
        await db.delete(schema.session).where(inArray(schema.session.userId, userIds));
        await db.delete(schema.account).where(inArray(schema.account.userId, userIds));
        await db.delete(schema.user).where(inArray(schema.user.id, userIds));
      }
      await removeUser(db, admin.userId);
      await pool.end();
    }
  });
});
