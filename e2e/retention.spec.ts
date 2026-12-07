import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq, sql } from "drizzle-orm";

import { transactionQueue } from "@campus-msot/core/jobs";
import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser } from "./support/hq";

test("real daily retention worker purges expired payloads and contacts while retaining identity and audit history", async () => {
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const actor = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.retention.${tag}@students.mirai.test`,
    name: "DEMO retention fixture",
  });
  const boss = transactionQueue(db);
  const now = new Date();
  const DAY = 86_400_000;
  let studentId: string | undefined;
  let importId: string | undefined;
  let exportId: string | undefined;
  let jobId: string | null = null;
  const verificationId = randomUUID();
  try {
    const [campus] = await db
      .select()
      .from(schema.campus)
      .where(eq(schema.campus.slug, "ghaziabad"));
    if (!campus) throw new Error("Missing DEMO campus.");
    const [student] = await db
      .insert(schema.student)
      .values({
        campusId: campus.id,
        userId: actor.userId,
        officialEmail: actor.email,
        rollNo: `DEMO-RET-${tag}`,
        fullName: "DEMO retained identity",
        phone: "+919876543210",
        status: "inactive",
        deactivatedAt: new Date(now.getTime() - 3 * 366 * DAY),
      })
      .returning();
    if (!student) throw new Error("Missing DEMO retention student.");
    studentId = student.id;
    await db
      .insert(schema.studentProfile)
      .values({ studentId, resumeUrl: "https://example.test/private" });
    await db.insert(schema.activationToken).values({
      purpose: "student_activation",
      studentId,
      tokenHash: randomUUID().replaceAll("-", "").repeat(2),
      expiresAt: new Date(now.getTime() - DAY),
    });
    await db.insert(schema.verification).values({
      id: verificationId,
      identifier: randomUUID(),
      value: actor.userId,
      expiresAt: new Date(now.getTime() - DAY),
    });
    await db.insert(schema.session).values({
      userId: actor.userId,
      token: randomUUID(),
      expiresAt: new Date(now.getTime() - DAY),
    });
    const oldImport = new Date(now.getTime() - 31 * DAY);
    const [importJob] = await db
      .insert(schema.importJob)
      .values({
        kind: "students",
        campusId: campus.id,
        createdBy: actor.userId,
        fileName: "DEMO-retention.csv",
        fileSha256: "a".repeat(64),
        status: "applied",
        createdAt: oldImport,
        expiresAt: new Date(oldImport.getTime() + DAY),
        retainUntil: new Date(oldImport.getTime() + 30 * DAY),
      })
      .returning();
    if (!importJob) throw new Error("Missing DEMO retention import.");
    importId = importJob.id;
    await db.insert(schema.importJobRow).values({
      jobId: importId,
      rowNo: 1,
      action: "create",
      createdAt: oldImport,
      parsed: { email: actor.email },
    });
    const [exportJob] = await db
      .insert(schema.exportJob)
      .values({
        requestedBy: actor.userId,
        listKey: "students",
        filters: {},
        scope: { audience: "super_admin", campusIds: "all" },
        columns: ["fullName"],
        rowCount: 1,
        containsSensitive: false,
        status: "ready",
        file: Buffer.from("%PDF-DEMO"),
        createdAt: new Date(now.getTime() - 25 * 60 * 60 * 1000),
        expiresAt: new Date(now.getTime() + DAY),
      })
      .returning();
    if (!exportJob) throw new Error("Missing DEMO retention export.");
    exportId = exportJob.id;
    const schedules = await db.execute<{ cron: string; timezone: string }>(
      sql`SELECT cron, timezone FROM pgboss.schedule WHERE name = 'maintenance.purge'`,
    );
    expect(schedules.rows).toContainEqual({ cron: "15 3 * * *", timezone: "Asia/Kolkata" });
    jobId = await boss.send(
      "maintenance.purge",
      { kind: "retention" },
      { singletonKey: `demo-retention-${tag}` },
    );
    if (!jobId) throw new Error("Retention job was not queued.");
    const id = jobId;
    await expect
      .poll(async () => (await boss.getJobById("maintenance.purge", id))?.state, {
        timeout: 30_000,
      })
      .toBe("completed");
    const [retained] = await db
      .select()
      .from(schema.student)
      .where(eq(schema.student.id, studentId));
    expect(retained).toMatchObject({
      id: studentId,
      fullName: student.fullName,
      rollNo: student.rollNo,
      officialEmail: `retained-${studentId}@students.invalid`,
      phone: null,
      status: "inactive",
    });
    expect(
      await db
        .select()
        .from(schema.activationToken)
        .where(eq(schema.activationToken.studentId, studentId)),
    ).toHaveLength(0);
    expect(
      await db.select().from(schema.verification).where(eq(schema.verification.id, verificationId)),
    ).toHaveLength(0);
    expect(
      await db.select().from(schema.session).where(eq(schema.session.userId, actor.userId)),
    ).toHaveLength(0);
    expect(
      await db.select().from(schema.importJobRow).where(eq(schema.importJobRow.jobId, importId)),
    ).toHaveLength(0);
    const [purgedExport] = await db
      .select()
      .from(schema.exportJob)
      .where(eq(schema.exportJob.id, exportId));
    expect(purgedExport).toMatchObject({ status: "expired", file: null, document: null });
    const audits = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "maintenance.purge"));
    expect(
      audits.some((row) => row.at >= now && row.actorRoles.includes("maintenance.purge")),
    ).toBe(true);
  } finally {
    if (jobId)
      await db.execute(
        sql`DELETE FROM pgboss.job WHERE name = 'maintenance.purge' AND id = ${jobId}::uuid`,
      );
    if (exportId) await db.delete(schema.exportJob).where(eq(schema.exportJob.id, exportId));
    if (importId) await db.delete(schema.importJob).where(eq(schema.importJob.id, importId));
    await db.delete(schema.verification).where(eq(schema.verification.id, verificationId));
    if (studentId) {
      await db
        .delete(schema.activationToken)
        .where(eq(schema.activationToken.studentId, studentId));
      await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, studentId));
      await db.delete(schema.student).where(eq(schema.student.id, studentId));
    }
    await removeUser(db, actor.userId);
    await pool.end();
  }
});
