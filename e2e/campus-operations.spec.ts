import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { and, eq, inArray, or, sql } from "drizzle-orm";

import { writeAudit } from "@campus-msot/core/audit";
import { schema } from "@campus-msot/db";
import { makeBatch, makeCampus, makeStudent } from "@campus-msot/db/test-fixtures";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  signInSuperAdmin,
  type ProvisionedUser,
} from "./support/hq";

test("follow-up reasons and CSV, read-only team, campus audit redaction, HQ filters and denied scopes", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const campus = await makeCampus(db, {
    slug: `demo-operations-${tag}`,
    name: `DEMO Operations ${tag}`,
  });
  const remoteCampus = await makeCampus(db, {
    slug: `demo-operations-remote-${tag}`,
    name: `DEMO Remote ${tag}`,
  });
  const batch = await makeBatch(db, campus.id, { label: "DEMO Operations batch" });
  const users: ProvisionedUser[] = [];
  const studentIds: string[] = [];
  const academicSecret = `DEMO-ACADEMIC-PRIVATE-${tag}`;
  const phoneSecret = `DEMO-PHONE-PRIVATE-${tag}`;
  const metaSecret = `DEMO-META-PRIVATE-${tag}`;
  const csvRequest = (href: string) => page.request.get(href, { timeout: 15_000 });
  try {
    const admin = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
      email: `demo.operations.${tag}@staff.mirai.test`,
      name: `DEMO Operator ${tag}`,
    });
    const president = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
      email: `demo.president.${tag}@students.mirai.test`,
      name: `DEMO President ${tag}`,
    });
    const owner = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
      email: `demo.review.owner.${tag}@students.mirai.test`,
      name: `DEMO Review Owner ${tag}`,
    });
    users.push(admin, president, owner);
    for (const [user, title] of [
      [admin, "campus_manager"],
      [president, "president"],
    ] as const) {
      await db
        .insert(schema.roleAssignment)
        .values({ userId: user.userId, role: "campus_admin", campusId: campus.id, title });
    }
    const student = await makeStudent(db, campus.id, {
      status: "active",
      fullName: `DEMO Followup Student ${tag}`,
      rollNo: `DEMO-OPS-${tag}`,
      officialEmail: `demo.followup.${tag}@students.mirai.test`,
      userId: owner.userId,
    });
    const presidentStudent = await makeStudent(db, campus.id, {
      status: "active",
      fullName: `DEMO President ${tag}`,
      officialEmail: president.email,
      userId: president.userId,
      rollNo: `DEMO-PRES-${tag}`,
    });
    const remote = await makeStudent(db, remoteCampus.id, {
      status: "active",
      fullName: `DEMO Remote Private ${tag}`,
      rollNo: `DEMO-REMOTE-${tag}`,
      officialEmail: `demo.remote.${tag}@students.mirai.test`,
    });
    studentIds.push(student.id, presidentStudent.id, remote.id);
    await db.insert(schema.enrolment).values({
      studentId: student.id,
      batchId: batch.id,
      startsOn: "2026-07-01",
      isActive: true,
      reason: "admission",
    });
    const work = await db.transaction(async (tx) => {
      const [item] = await tx
        .insert(schema.workItem)
        .values({
          studentId: student.id,
          campusId: campus.id,
          title: `DEMO Audit Achievement ${tag}`,
          kind: "achievement",
          status: "pending",
          submittedAt: new Date(),
        })
        .returning();
      if (!item) throw new Error("Missing DEMO review fixture");
      await tx.insert(schema.achievement).values({
        workItemId: item.id,
        description: "DEMO final audit review evidence",
        issuer: "DEMO Campus",
        eventName: "DEMO Campus Showcase",
        achievedOn: "2026-12-01",
        resultRank: "Finalist",
        category: "other",
        proofUrl: "https://example.test/proof",
      });
      return item;
    });
    const audit = await writeAudit(
      {
        actor: { kind: "user", userId: admin.userId },
        action: "student.update",
        entityType: "student",
        entityId: student.id,
        campusId: campus.id,
        before: { fullName: "DEMO Previous Name", phone: phoneSecret },
        after: { fullName: student.fullName, status: "active", phone: phoneSecret },
        meta: { detail: metaSecret },
      },
      db,
    );
    const academic = await writeAudit(
      {
        actor: { kind: "user", userId: admin.userId },
        action: "academic.update",
        entityType: "academic_cell",
        entityId: student.id,
        campusId: campus.id,
        before: { value: "DEMO previous academic value" },
        after: { value: academicSecret },
      },
      db,
    );
    await writeAudit(
      {
        actor: { kind: "user", userId: admin.userId },
        action: "student.update",
        entityType: "student",
        campusId: remoteCampus.id,
        after: { fullName: remote.fullName },
      },
      db,
    );

    await signIn(page, admin);
    await expect(page).toHaveURL(/\/admin$/u);
    const backlog = page.locator('[data-overview-tile="verification-pending"]');
    await expect(backlog.locator("data")).toHaveAttribute("value", "1");
    await backlog.getByRole("link").click();
    await expect(
      page.getByRole("heading", { name: "Verification queue", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: work.title, exact: true }).click();
    await page.getByLabel("Private note", { exact: true }).fill(metaSecret);
    await page.getByRole("button", { name: "Verify", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Decision saved" })).toBeVisible();
    const [verified] = await db
      .select()
      .from(schema.workItem)
      .where(eq(schema.workItem.id, work.id));
    expect(verified?.status).toBe("verified");
    const reviews = await db
      .select()
      .from(schema.workReview)
      .where(eq(schema.workReview.workItemId, work.id));
    expect(reviews).toHaveLength(1);
    expect(reviews[0]?.reviewerUserId).toBe(admin.userId);
    expect(reviews[0]?.privateNote).toBe(metaSecret);
    const queued = await db.execute<{ id: string }>(sql`
      select id from pgboss.job where name = 'readiness.recompute.student'
        and data->>'studentId' = ${student.id} and state = 'created'
    `);
    expect(queued.rows).toHaveLength(1);
    await page.goto("/admin");
    await expect(page.locator('[data-overview-tile="verification-pending"] data')).toHaveAttribute(
      "value",
      "0",
    );
    const preview = page.locator(`[data-followup-student="${student.id}"]`);
    await expect(preview).toContainText("no_coding_handle");
    await page.getByRole("link", { name: "View students needing follow-up" }).click();
    await expect(page).toHaveURL(/\/admin\/followup/u);
    const row = page.locator(`[data-followup-student="${student.id}"]`);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("no_coding_handle");
    await expect(row).toContainText("Link a coding platform handle.");
    await expect(row).not.toContainText(/active_backlogs|low_attendance/u);
    const followupCsv = await csvRequest(
      (await page.getByRole("link", { name: "Export follow-up CSV" }).getAttribute("href"))!,
    );
    expect(followupCsv.status()).toBe(200);
    const staffCsv = await followupCsv.text();
    expect(staffCsv).toContain("no_coding_handle");
    expect(staffCsv).not.toMatch(/active_backlogs|low_attendance/u);
    expect(staffCsv).not.toContain(remote.fullName);
    expect(staffCsv.split(student.fullName)).toHaveLength(2);
    await page
      .getByRole("combobox", { name: "Reason", exact: true })
      .selectOption("no_coding_handle");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page.locator(`[data-followup-student="${student.id}"]`)).toHaveCount(1);
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
    await page.screenshot({
      path: `/tmp/p21-3-followup-${testInfo.project.name}.png`,
      fullPage: true,
    });

    await page.goto("/admin/team");
    await expect(page.getByRole("heading", { name: "Campus team" })).toBeVisible();
    const team = page.getByRole("table");
    await expect(team).toContainText("Campus Manager");
    await expect(team).toContainText(`DEMO Operator ${tag}`);
    await expect(team).toContainText(`DEMO President ${tag}`);
    await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
    const [recorded] = await db
      .select({ lastLoginAt: schema.user.lastLoginAt, lastActivityAt: schema.user.lastActivityAt })
      .from(schema.user)
      .where(eq(schema.user.id, admin.userId));
    expect(recorded?.lastLoginAt).toBeInstanceOf(Date);
    expect(recorded?.lastActivityAt).toBeInstanceOf(Date);
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );

    await page.goto("/admin");
    await page.getByRole("link", { name: "View campus actions in 30 days" }).click();
    await expect(page).toHaveURL(/recentDays=30/u);
    await expect(page.getByRole("heading", { name: "Campus activity" })).toBeVisible();
    await expect(page.locator(`[data-audit-id="${audit.id}"]`)).toContainText(student.fullName);
    await expect(page.locator(`[data-audit-id="${academic.id}"]`)).toContainText(
      "Sensitive values hidden.",
    );
    const body = await page.content();
    for (const hidden of [academicSecret, phoneSecret, metaSecret, remote.fullName])
      expect(body).not.toContain(hidden);
    const auditCsv = await csvRequest("/api/v1/exports/audit.csv");
    expect(auditCsv.status()).toBe(200);
    const campusCsv = await auditCsv.text();
    for (const hidden of [academicSecret, phoneSecret, metaSecret, remote.fullName])
      expect(campusCsv).not.toContain(hidden);
    expect(
      (await csvRequest(`/api/v1/exports/audit.csv?campusId=${remoteCampus.id}`)).status(),
    ).toBe(403);
    expect(
      (await csvRequest(`/api/v1/exports/followup.csv?campusId=${remoteCampus.id}`)).status(),
    ).toBe(403);
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
    await page.screenshot({
      path: `/tmp/p21-3-activity-${testInfo.project.name}.png`,
      fullPage: true,
    });
    for (const path of ["/admin", "/admin/followup", "/admin/team", "/admin/activity"]) {
      await page.goto(`${path}?campusId=${remoteCampus.id}`);
      await expect(
        page.getByRole("heading", { name: "You don't have access to this" }),
      ).toBeVisible();
      expect(await page.content()).not.toContain(remote.fullName);
    }
    const denied = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorUserId, admin.userId),
          eq(schema.auditLog.action, "authz.denied"),
          sql`${schema.auditLog.meta}->>'actionKey' = 'route.zone.admin'`,
        ),
      );
    expect(denied.length).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/login/u);
    await signIn(page, president);
    await expect(page).toHaveURL(/\/admin$/u);
    await page.goto("/admin/followup");
    const presidentBody = await page.content();
    expect(presidentBody).not.toMatch(/active_backlogs|low_attendance/u);
    const presidentCsv = await csvRequest("/api/v1/exports/followup.csv");
    expect(presidentCsv.status()).toBe(200);
    expect(await presidentCsv.text()).not.toMatch(/active_backlogs|low_attendance/u);
    await page.goto("/hq/audit");
    await expect(
      page.getByRole("heading", { name: "You don't have access to this" }),
    ).toBeVisible();
    await page.goto("/admin/team");
    await expect(page.getByRole("table")).toContainText(`DEMO Operator ${tag}`);
    const [afterLogout] = await db
      .select({ lastLoginAt: schema.user.lastLoginAt })
      .from(schema.user)
      .where(eq(schema.user.id, admin.userId));
    expect(afterLogout?.lastLoginAt?.toISOString()).toBe(recorded?.lastLoginAt?.toISOString());

    await page.context().clearCookies();
    const hq = await signInSuperAdmin(page, db, env.BETTER_AUTH_SECRET!, `operations-${tag}`);
    users.push(hq);
    await page.goto(`/hq/audit?action=student.update&actor=${admin.userId}`);
    await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Audit entries" })).toContainText(remote.fullName);
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    await page.getByRole("combobox", { name: "Campus", exact: true }).selectOption(campus.id);
    await page.getByLabel("Action", { exact: true }).fill("academic.update");
    await page.getByLabel("Entity", { exact: true }).fill(student.id);
    await page.getByLabel("From date (IST)", { exact: true }).fill(today);
    await page.getByLabel("Through date (IST)", { exact: true }).fill(today);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page.locator("[data-audit-id]")).toHaveCount(1);
    await expect(page.locator(`[data-audit-id="${academic.id}"]`)).toContainText(academicSecret);
    const hqCsv = await csvRequest(
      (await page.getByRole("link", { name: "Export audit CSV" }).getAttribute("href"))!,
    );
    expect(hqCsv.status()).toBe(200);
    const hqContent = await hqCsv.text();
    expect(hqContent).toContain(academicSecret);
    expect(hqContent).not.toContain(remote.fullName);
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );
    await page.screenshot({
      path: `/tmp/p21-3-hq-audit-${testInfo.project.name}.png`,
      fullPage: true,
    });
    await page.goto("/hq/audit?actor=DEMO-no-such-actor");
    await expect(page.getByText("No audit entries match these filters.")).toBeVisible();
  } finally {
    await db.delete(schema.auditLog).where(
      or(
        inArray(schema.auditLog.campusId, [campus.id, remoteCampus.id]),
        inArray(
          schema.auditLog.actorUserId,
          users.map((user) => user.userId),
        ),
      ),
    );
    if (studentIds.length) {
      await db.execute(sql`delete from pgboss.job
        where name = 'readiness.recompute.student'
          and data->>'studentId' in (${sql.join(
            studentIds.map((id) => sql`${id}`),
            sql`, `,
          )})`);
      await db
        .delete(schema.readinessScoreCurrent)
        .where(inArray(schema.readinessScoreCurrent.studentId, studentIds));
      const items = db
        .select({ id: schema.workItem.id })
        .from(schema.workItem)
        .where(inArray(schema.workItem.studentId, studentIds));
      await db.delete(schema.achievement).where(inArray(schema.achievement.workItemId, items));
      await db.delete(schema.workReview).where(inArray(schema.workReview.workItemId, items));
      await db.delete(schema.workItem).where(inArray(schema.workItem.studentId, studentIds));
      await db.delete(schema.enrolment).where(inArray(schema.enrolment.studentId, studentIds));
      await db.delete(schema.student).where(inArray(schema.student.id, studentIds));
    }
    for (const user of users) await removeUser(db, user.userId);
    await db.delete(schema.batch).where(eq(schema.batch.id, batch.id));
    await db.delete(schema.campus).where(inArray(schema.campus.id, [campus.id, remoteCampus.id]));
    await pool.end();
  }
});
