/**
 * Prompt 8.4 E2E: streaming CSV export from DataTable's exportSlot on /admin/students and
 * /hq/students, UTF-8 BOM + full unpaginated filtered rows, campus & audience isolation,
 * audit logging (`export.csv`), and student denial (403).
 */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, signIn, signInSuperAdmin } from "./support/hq";

test.describe("Streaming CSV exports (Prompt 8.4)", () => {
  test("campus admin exports full filtered campus CSV + audits export.csv; student is denied 403", async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { db, pool, env } = openOwnerDb();
    const secret = env.BETTER_AUTH_SECRET!;
    const suffix = randomUUID().slice(0, 6);

    const [ghaziabad] = await db
      .select({ id: schema.campus.id })
      .from(schema.campus)
      .where(eq(schema.campus.slug, "ghaziabad"));
    if (!ghaziabad) throw new Error("Expected seeded campus 'ghaziabad'.");

    const admin = await provisionUser(db, secret, {
      email: `e2e.exp.ca.${testInfo.project.name}.${suffix}@staff.mirai.test`,
      name: `E2E Exp CA ${suffix}`,
    });
    await db.insert(schema.roleAssignment).values({
      id: randomUUID(),
      userId: admin.userId,
      role: "campus_admin",
      campusId: ghaziabad.id,
      title: "campus_manager",
    });

    const studentUser = await provisionUser(db, secret, {
      email: `e2e.exp.stu.${testInfo.project.name}.${suffix}@students.mirai.test`,
      name: `E2E Exp Stu ${suffix}`,
    });
    const [stuRow] = await db
      .insert(schema.student)
      .values({
        campusId: ghaziabad.id,
        userId: studentUser.userId,
        rollNo: `EXP-STU-${suffix.toUpperCase()}`,
        fullName: `E2E Exp Student ${suffix}`,
        officialEmail: studentUser.email,
        status: "active",
        activatedAt: new Date(),
      })
      .returning();

    try {
      // Anonymous GET is 401
      const anonRes = await request.get("/api/v1/exports/students.csv");
      expect(anonRes.status()).toBe(401);

      // Campus Admin visits /admin/students (paged 25 per page) and downloads CSV via exportSlot
      await signIn(page, admin);
      await expect(page).toHaveURL(/\/admin$/);
      await page.goto("/admin/students?page=2&pageSize=25");

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: "Export CSV" }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^students-\d{4}-\d{2}-\d{2}\.csv$/);
      const path = await download.path();
      if (!path) throw new Error("Expected downloaded CSV path");
      const rawBytes = await readFile(path);
      // UTF-8 BOM check
      expect(rawBytes[0]).toBe(0xef);
      expect(rawBytes[1]).toBe(0xbb);
      expect(rawBytes[2]).toBe(0xbf);
      const csvText = rawBytes.subarray(3).toString("utf8");

      // Unpaginated: contains page 1 DEMO-001 as well as later rows; excludes Jaipur DEMO-241
      expect(csvText.split("\n")[0]).toContain("rollNo,fullName,officialEmail,phone");
      expect(csvText).toContain("DEMO-001");
      expect(csvText).not.toContain("DEMO-241");

      // Audit row written for export.csv
      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.actorUserId, admin.userId),
            eq(schema.auditLog.action, "export.csv"),
          ),
        );
      expect(audits.length).toBeGreaterThanOrEqual(1);
      const meta = audits[0]!.meta as {
        list_key: string;
        row_count: number;
        columns: string[];
        contains_sensitive: boolean;
      };
      expect(meta.list_key).toBe("students");
      expect(meta.row_count).toBeGreaterThan(25);
      expect(meta.contains_sensitive).toBe(true);
      expect(meta.columns).toContain("phone");

      // Student user is denied 403 when requesting /api/v1/exports/students.csv
      await page.context().clearCookies();
      await signIn(page, studentUser);
      await page.waitForURL(/\/(app|profile)/);
      const stuRes = await page.request.get("/api/v1/exports/students.csv");
      expect(stuRes.status()).toBe(403);
    } finally {
      await db.delete(schema.student).where(eq(schema.student.id, stuRow!.id));
      await removeUser(db, studentUser.userId);
      await removeUser(db, admin.userId);
      await pool.end();
    }
  });

  test("HQ downloads all-campus and filtered-campus CSV from /hq/students", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { db, pool, env } = openOwnerDb();
    const sa = await signInSuperAdmin(
      page,
      db,
      env.BETTER_AUTH_SECRET!,
      `hq-exp-${testInfo.project.name}`,
    );

    try {
      await page.goto("/hq/students");
      const [allDownload] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: "Export CSV" }).click(),
      ]);
      const allPath = await allDownload.path();
      const allText = (await readFile(allPath)).subarray(3).toString("utf8");
      expect(allText).toContain("DEMO-001");
      expect(allText).toContain("DEMO-241");

      await page.getByLabel("Campus filter").selectOption({ label: "Jaipur" });
      await expect(
        page.getByRole("heading", { level: 1, name: "Students · Jaipur" }),
      ).toBeVisible();
      const [jaipurDownload] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: "Export CSV" }).click(),
      ]);
      const jPath = await jaipurDownload.path();
      const jText = (await readFile(jPath)).subarray(3).toString("utf8");
      expect(jText).toContain("DEMO-241");
      expect(jText).not.toContain("DEMO-001");
    } finally {
      await removeUser(db, sa.userId);
      await pool.end();
    }
  });
});
