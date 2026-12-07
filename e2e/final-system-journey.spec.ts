import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import { expect as playwrightExpect, test, type BrowserContext, type Page } from "@playwright/test";
import { eq, inArray, sql } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import {
  E2E_PASSWORD,
  openOwnerDb,
  provisionUser,
  removeCampus,
  removeUser,
  signIn,
  signInSuperAdmin,
  waitForMailText,
  type ProvisionedUser,
} from "./support/hq";
import { parsePdf } from "./support/pdf";
import { clearStudentPlatformData } from "./support/platform-cleanup";

const expect = playwrightExpect.configure({ timeout: 15_000 });

const TITLES = ["campus_manager", "faculty_coordinator", "president", "vice_president"] as const;

test("final system: one roster identity across HQ, all admin titles, student and guest", async ({
  page: hqPage,
  browser,
}, testInfo) => {
  test.setTimeout(480_000);
  hqPage.setDefaultTimeout(15_000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const slug = `demo-final-${tag}`;
  const campusName = `DEMO Final ${tag}`;
  const studentName = `DEMO Journey ${tag}`;
  const email = `demo.journey.${tag}@students.mirai.test`;
  const roll = `DEMO-FINAL-${tag.toUpperCase()}`;
  const users: ProvisionedUser[] = [];
  const contexts: BrowserContext[] = [];
  const studentAdminIds: string[] = [];
  const admins: { title: (typeof TITLES)[number]; page: Page }[] = [];
  const steps: { role: string; step: string }[] = [];
  const record = (role: string, step: string): void => {
    steps.push({ role, step });
  };
  let campusId: string | undefined;
  let studentId: string | undefined;
  let studentUserId: string | null = null;
  let importId: string | undefined;
  let opportunityId: string | undefined;
  let snapshotId: string | undefined;
  const newPage = async (): Promise<Page> => {
    const context = await browser.newContext({
      viewport:
        testInfo.project.name === "mobile-390"
          ? { width: 390, height: 844 }
          : { width: 1280, height: 720 },
      baseURL: testInfo.project.use.baseURL,
      isMobile: testInfo.project.name === "mobile-390",
      hasTouch: testInfo.project.name === "mobile-390",
    });
    contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    return page;
  };
  try {
    users.push(await signInSuperAdmin(hqPage, db, env.BETTER_AUTH_SECRET!, tag));
    await test.step("HQ creates a campus, batch, section and current-session year map", async () => {
      await hqPage.goto("/hq/campuses");
      const form = hqPage.getByRole("region", { name: "Add a campus" });
      await form.getByLabel("Name").fill(campusName);
      await form.getByLabel("Slug").fill(slug);
      await form.getByLabel("City").fill("DEMO City");
      await form.getByLabel("State").fill("DEMO State");
      await form.getByRole("button", { name: "Create campus" }).click();
      await expect(hqPage).toHaveURL(new RegExp(`/hq/campuses/${slug}\\?saved=created$`));
      const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, slug));
      if (!campus) throw new Error("Missing created campus");
      campusId = campus.id;
      await hqPage.getByRole("tab", { name: "Batches", exact: true }).click();
      const panel = hqPage.getByRole("tabpanel");
      await panel.getByText("Add a batch", { exact: true }).click();
      await panel.getByLabel("Start year").fill("2026");
      await panel.getByLabel("End year").fill("2030");
      await panel.getByRole("button", { name: "Add batch", exact: true }).click();
      await expect(panel.getByTestId("batch-row")).toContainText("2026–2030");
      await hqPage.getByRole("tab", { name: "Sections", exact: true }).click();
      await panel.getByText("Add a section", { exact: true }).click();
      await panel.getByLabel("Batch").selectOption({ label: "2026–2030" });
      await panel.getByLabel("Section code").fill("A");
      await panel.getByRole("button", { name: "Add section", exact: true }).click();
      await expect(panel.getByTestId("section-row")).toContainText("Section A");
      const [session] = await db
        .select()
        .from(schema.academicSession)
        .where(eq(schema.academicSession.isCurrent, true));
      if (!session) throw new Error("Missing current session");
      await hqPage.getByRole("tab", { name: "Year map", exact: true }).click();
      await panel.getByText("Set a year of study", { exact: true }).click();
      await panel.getByLabel("Batch").selectOption({ label: "2026–2030" });
      await panel.getByLabel(/^Session/).selectOption(session.id);
      await panel.getByLabel("Year of study", { exact: true }).fill("1");
      await panel.getByRole("button", { name: "Save year of study" }).click();
      await expect(panel.getByRole("cell", { name: "Year 1", exact: true })).toBeVisible();
      record("super_admin", "campus/batch/section/year-map created through UI");
    });
    // Identity/grant provisioning is fixture setup; every domain mutation below uses the application.
    for (const title of TITLES) {
      const isStudent = title === "president" || title === "vice_president";
      const user = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
        email: `demo.final.${title}.${tag}@${isStudent ? "students" : "staff"}.mirai.test`,
        name: `DEMO ${title}`,
      });
      users.push(user);
      if (isStudent) {
        const [studentAdmin] = await db
          .insert(schema.student)
          .values({
            campusId: campusId!,
            userId: user.userId,
            fullName: `DEMO ${title} ${tag}`,
            officialEmail: user.email,
            rollNo: `DEMO-${title}-${tag}`,
            status: "active",
            activatedAt: new Date(),
          })
          .returning();
        if (!studentAdmin) throw new Error("Missing student admin fixture");
        studentAdminIds.push(studentAdmin.id);
        const [batch] = await db
          .select()
          .from(schema.batch)
          .where(eq(schema.batch.campusId, campusId!));
        if (!batch) throw new Error("Missing journey batch");
        await db.insert(schema.enrolment).values({
          studentId: studentAdmin.id,
          batchId: batch.id,
          startsOn: "2026-07-01",
          isActive: true,
          reason: "admission",
        });
      }
      await db
        .insert(schema.roleAssignment)
        .values({ userId: user.userId, role: "campus_admin", campusId: campusId!, title });
      const page = await newPage();
      await signIn(page, user);
      await expect(page).toHaveURL(/\/admin$/);
      admins.push({ title, page });
    }
    const studentPage = await newPage();
    await test.step("manager imports one student; emailed activation and onboarding preserve that identity", async () => {
      const page = admins[0]!.page;
      await page.goto("/admin/students/import");
      await page.getByLabel(/CSV file/).setInputFiles({
        name: "DEMO-final-roster.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          `roll_no,name,email,year,section\n${roll},${studentName},${email},1,A\n`,
        ),
      });
      await page.getByRole("button", { name: "Upload and preview" }).click();
      await expect(page).toHaveURL(/\/admin\/imports\/[0-9a-f-]{36}$/);
      importId = page.url().split("/").at(-1)!;
      expect(
        await db.select().from(schema.student).where(eq(schema.student.officialEmail, email)),
      ).toHaveLength(0);
      await page.getByLabel("Send activation emails to new students").check();
      await page.getByRole("button", { name: "Confirm import" }).click();
      await expect(page).toHaveURL(/saved=applied&emails=queued/);
      const [student] = await db
        .select()
        .from(schema.student)
        .where(eq(schema.student.officialEmail, email));
      if (!student) throw new Error("Missing imported student");
      studentId = student.id;
      expect(student.campusId).toBe(campusId);
      const mail = await waitForMailText(email, "Activate your Campus MSOT student account");
      const link = mail.match(/https?:\/\/\S+\/activate\/verify\?token=\S+/)?.[0];
      if (!link) throw new Error("Missing activation link");
      const url = new URL(link);
      await studentPage.goto(url.pathname + url.search);
      await studentPage.getByLabel(/^Roll number/).fill(roll);
      await studentPage.getByLabel(/^Password/).fill(E2E_PASSWORD);
      await studentPage.getByLabel(/^Confirm password/).fill(E2E_PASSWORD);
      await studentPage.getByRole("button", { name: "Activate account" }).click();
      await expect(studentPage).toHaveURL(/\/app\/onboarding$/);
      await studentPage
        .getByRole("textbox", { name: /^GitHub/ })
        .fill(`https://github.com/demo-final-${tag}`);
      await studentPage.getByLabel(/^LinkedIn/).fill(`https://linkedin.com/in/demo-final-${tag}`);
      await studentPage.getByLabel(/^Resume URL/).fill("https://example.test/demo-resume");
      await studentPage.getByLabel(/^LeetCode/).fill(`demo_final_${tag}`);
      await studentPage.getByRole("button", { name: "Save and continue" }).click();
      await expect(studentPage).toHaveURL(
        (url) => url.pathname === "/app/onboarding" && url.searchParams.get("step") === "2",
      );
      await studentPage.getByRole("link", { name: "Skip for now" }).click();
      await expect(studentPage.getByTestId("member-preview")).toContainText(studentName);
      await studentPage.getByRole("button", { name: "Finish and open the portal" }).click();
      await expect(studentPage).toHaveURL(/\/app\?welcome=1$/);
      const [active] = await db
        .select()
        .from(schema.student)
        .where(eq(schema.student.id, studentId));
      studentUserId = active?.userId ?? null;
      expect(active?.status).toBe("active");
      expect(studentUserId).toBeTruthy();
      record("campus_manager", "dry-run, import, activation email");
      record("student", "same imported identity activated and onboarded");
    });
    for (const { title, page } of admins) {
      await test.step(`${title} follows the same student from roster through verification and readiness`, async () => {
        await page.goto(`/admin/students/${studentId}`);
        await expect(page.getByRole("heading", { level: 1 })).toContainText(studentName);
        await studentPage.goto("/app/me/work/new?kind=project");
        await studentPage.getByLabel(/^Title/).fill(`DEMO ${title} ${tag}`);
        await studentPage.getByLabel(/^Short description/).fill("DEMO final acceptance project");
        await studentPage.getByLabel(/^Full description/).fill("DEMO connected role journey");
        await studentPage.getByLabel(/^Category/).selectOption("personal");
        await studentPage.getByLabel(/^Your role/).fill("Developer");
        await studentPage.getByLabel(/^Live URL/).fill(`https://example.test/${title}`);
        await studentPage.getByRole("button", { name: "Submit for review", exact: true }).click();
        await expect(studentPage.getByTestId("work-status")).toHaveText("In review");
        const workId = new URL(studentPage.url()).pathname.split("/").at(-1)!;
        await page.goto(`/admin/verification?student=${studentId}&item=${workId}&itemKind=project`);
        await page.getByLabel("Mentor rating", { exact: true }).fill("4");
        await page.getByLabel("Live link works").check();
        await page.getByLabel("Private note", { exact: true }).fill(`DEMO private ${title}`);
        await page.getByRole("button", { name: "Verify", exact: true }).click();
        await expect(page.getByRole("status").filter({ hasText: "Decision saved" })).toBeVisible();
        await studentPage.reload();
        await expect(studentPage.getByTestId("work-status")).toHaveText("Verified");
        await expect(studentPage.locator("body")).not.toContainText(`DEMO private ${title}`);
        await expect
          .poll(
            async () =>
              Number(
                (
                  await db
                    .select()
                    .from(schema.readinessScoreCurrent)
                    .where(eq(schema.readinessScoreCurrent.studentId, studentId!))
                )[0]?.total ?? 0,
              ),
            { timeout: 90_000 },
          )
          .toBeGreaterThan(0);
        await page.goto("/admin/readiness");
        await expect(page.locator("body")).toContainText(studentName);
        record(title, "same roster student -> submitted project -> verified -> readiness");
      });
    }
    await test.step("HQ freezes that student's score and publishes a targeted opportunity", async () => {
      await hqPage.goto("/hq/readiness/snapshots");
      const label = "2099-Q1";
      await hqPage.getByLabel("Quarter label").fill(label);
      await hqPage.getByRole("button", { name: "Create snapshot" }).click();
      await expect(hqPage.getByText(`${label} queued. Refresh to see its status.`)).toBeVisible();
      await expect
        .poll(
          async () => {
            const [row] = await db
              .select()
              .from(schema.readinessSnapshot)
              .where(eq(schema.readinessSnapshot.label, label));
            snapshotId = row?.id;
            return row?.status;
          },
          { timeout: 90_000 },
        )
        .toBe("complete");
      const [row] = await db
        .select()
        .from(schema.readinessSnapshotRow)
        .where(eq(schema.readinessSnapshotRow.studentId, studentId!));
      expect(row?.snapshotId).toBe(snapshotId);
      expect(row?.campusId).toBe(campusId);
      await studentPage.goto("/app/me/readiness");
      await expect(studentPage.locator("body")).toContainText(label);
      await hqPage.goto("/hq/opportunities/new");
      await hqPage.getByLabel("Title", { exact: true }).fill(`DEMO Journey opportunity ${tag}`);
      await hqPage.getByLabel("Organiser").fill("DEMO HQ");
      await hqPage.getByLabel("Description", { exact: true }).fill("DEMO same-cohort opportunity");
      await hqPage.getByLabel("Apply URL (HTTPS)").fill("https://example.test/apply");
      await hqPage.getByRole("group", { name: "Target campuses" }).getByLabel(campusName).check();
      await hqPage.getByRole("button", { name: "Save and publish" }).click();
      await expect(hqPage).toHaveURL(/\/hq\/opportunities\/[0-9a-f-]+$/);
      opportunityId = new URL(hqPage.url()).pathname.split("/").at(-1)!;
      await studentPage.goto(`/app/opportunities/item/${opportunityId}`);
      await studentPage.getByRole("button", { name: "Save", exact: true }).click();
      await expect(studentPage.getByRole("button", { name: /Saved/ })).toBeVisible();
      record("super_admin", "same student snapshot row and targeted opportunity");
      record("student", "verified work, own snapshot timeline, saved opportunity");
    });
    for (const { title, page } of [...admins, { title: "super_admin", page: hqPage }]) {
      await test.step(`${title} finishes with scoped reports and real CSV/PDF downloads`, async () => {
        const zone = title === "super_admin" ? "hq" : "admin";
        await page.goto(`/${zone}/opportunities/${opportunityId}`);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("Edit opportunity");
        await expect(page.getByLabel("Title", { exact: true })).toHaveValue(
          `DEMO Journey opportunity ${tag}`,
        );
        await page.goto(`/${zone}/reports/verification?campusId=${campusId}`);
        await expect(page.getByRole("heading", { level: 1 })).toContainText(
          "Verification status and age",
        );
        const menu = page.locator('[data-export-list="reports.verification"]');
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          menu.getByRole("link", { name: "Export filtered CSV", exact: true }).click(),
        ]);
        const csv = await readFile(await download.path(), "utf8");
        expect(csv).toContain(campusName);
        expect(csv).not.toContain("DEMO private");
        const [pdfDownload] = await Promise.all([
          page.waitForEvent("download"),
          menu.getByRole("button", { name: "Export PDF", exact: true }).click(),
        ]);
        const pdf = await parsePdf(new Uint8Array(await readFile(await pdfDownload.path())));
        expect(pdf.pages.join(" ")).toContain(campusName);
        expect(pdf.pages.join(" ")).not.toContain("DEMO private");
        await page.screenshot({ path: testInfo.outputPath(`${title}-report.png`), fullPage: true });
        record(title, "targeted opportunity -> verification report -> parsed CSV and PDF");
      });
    }
    await test.step("student own export and guest boundaries close the journey", async () => {
      const own = await studentPage.request.post("/api/v1/me/export", {
        data: { format: "json" },
        headers: { origin: new URL(studentPage.url()).origin },
      });
      expect(own.status()).toBe(200);
      const body = await own.text();
      expect(body).toContain(studentName);
      expect(body).not.toContain("DEMO private");
      expect((await studentPage.request.get("/api/v1/exports/students.csv")).status()).toBe(403);
      const guest = await newPage();
      for (const path of [
        "/app",
        "/admin/students",
        "/hq",
        `/app/opportunities/item/${opportunityId}`,
      ]) {
        await guest.goto(path);
        await expect(guest).toHaveURL(/\/login\?next=/);
        await expect(guest.locator("body")).not.toContainText(studentName);
      }
      await guest.goto("/practice");
      await expect(guest.getByRole("heading", { level: 1 })).toBeVisible();
      record("student", "own-data export; staff export denied");
      record("anonymous", "all private journey entry points denied; public practice accessible");
      const editor = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
        email: `demo.final.editor.${tag}@staff.mirai.test`,
        name: "DEMO reserved content editor",
      });
      users.push(editor);
      await db
        .insert(schema.roleAssignment)
        .values({ userId: editor.userId, role: "content_editor" });
      const editorPage = await newPage();
      await signIn(editorPage, editor);
      await expect(editorPage).not.toHaveURL(/\/login$/);
      for (const path of ["/admin/students", "/hq", "/app"]) {
        await editorPage.goto(path);
        await expect(editorPage.locator("body")).not.toContainText(studentName);
        expect((await editorPage.request.get("/api/v1/exports/students.csv")).status()).toBe(403);
      }
      await editorPage.goto("/practice");
      await expect(editorPage.getByRole("heading", { level: 1 })).toBeVisible();
      record(
        "content_editor",
        "reserved role has no roster, staff export or member data; practice remains public placeholder",
      );
    });
    await writeFile(
      testInfo.outputPath("role-journey.json"),
      JSON.stringify({ studentId, campusId, snapshotId, opportunityId, steps }, null, 2),
    );
  } catch (error: unknown) {
    await writeFile(
      testInfo.outputPath("journey-failure.txt"),
      error instanceof Error ? (error.stack ?? error.message) : String(error),
    );
    for (const [index, context] of contexts.entries()) {
      const page = context.pages()[0];
      if (page)
        await page.screenshot({
          path: testInfo.outputPath(`failure-role-${index}.png`),
          fullPage: true,
        });
    }
    throw error;
  } finally {
    for (const context of contexts) await context.close();
    if (opportunityId)
      await db.delete(schema.opportunity).where(eq(schema.opportunity.id, opportunityId));
    if (snapshotId) {
      await db.execute(
        sql`delete from pgboss.job where name = 'readiness.snapshot' and data->>'snapshotId' = ${snapshotId}`,
      );
      await db
        .delete(schema.readinessSnapshotRow)
        .where(eq(schema.readinessSnapshotRow.snapshotId, snapshotId));
      await db.delete(schema.readinessSnapshot).where(eq(schema.readinessSnapshot.id, snapshotId));
    }
    if (importId) await db.delete(schema.importJob).where(eq(schema.importJob.id, importId));
    if (studentId) {
      const [student] = await db
        .select()
        .from(schema.student)
        .where(eq(schema.student.id, studentId));
      studentUserId = student?.userId ?? studentUserId;
      await clearStudentPlatformData(db, studentId);
      const id = studentId;
      await db.transaction(async (tx) => {
        await tx.select().from(schema.student).where(eq(schema.student.id, id)).for("update");
        const work = await tx
          .select({ id: schema.workItem.id })
          .from(schema.workItem)
          .where(eq(schema.workItem.studentId, id));
        const ids = work.map((row) => row.id);
        if (ids.length) {
          await tx.delete(schema.workReview).where(inArray(schema.workReview.workItemId, ids));
          await tx.delete(schema.project).where(inArray(schema.project.workItemId, ids));
          await tx.delete(schema.workItem).where(inArray(schema.workItem.id, ids));
        }
        await tx.delete(schema.activationToken).where(eq(schema.activationToken.studentId, id));
        await tx
          .delete(schema.readinessScoreCurrent)
          .where(eq(schema.readinessScoreCurrent.studentId, id));
        await tx
          .delete(schema.readinessSnapshotRow)
          .where(eq(schema.readinessSnapshotRow.studentId, id));
        await tx.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, id));
        await tx
          .delete(schema.fieldVisibilityOverride)
          .where(eq(schema.fieldVisibilityOverride.studentId, id));
        await tx.delete(schema.enrolment).where(eq(schema.enrolment.studentId, id));
        await tx.delete(schema.student).where(eq(schema.student.id, id));
      });
    }
    if (studentAdminIds.length) {
      await db
        .delete(schema.readinessScoreCurrent)
        .where(inArray(schema.readinessScoreCurrent.studentId, studentAdminIds));
      await db
        .delete(schema.readinessSnapshotRow)
        .where(inArray(schema.readinessSnapshotRow.studentId, studentAdminIds));
      await db.delete(schema.enrolment).where(inArray(schema.enrolment.studentId, studentAdminIds));
      await db.delete(schema.student).where(inArray(schema.student.id, studentAdminIds));
    }
    if (studentUserId) await removeUser(db, studentUserId);
    for (const user of users) await removeUser(db, user.userId);
    if (campusId) await removeCampus(db, campusId);
    await pool.end();
  }
});
