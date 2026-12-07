import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

import { JOB_QUEUES, schema, type Executor } from "@campus-msot/db";
import {
  makeCampus,
  makeExternalAccount,
  makeStudent,
  makeUser,
} from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import * as audit from "../audit";
import { getSetting, setSetting } from "../settings";
import { contactRetentionCutoff, maintenancePurgeJob, runMaintenancePurge } from "./purge";

const NOW = new Date("2026-12-04T03:00:00Z");
const DAY = 86_400_000;
const past = new Date(NOW.getTime() - 1);
const future = new Date(NOW.getTime() + 1);

async function subject(db: Executor, overrides: Partial<typeof schema.student.$inferInsert> = {}) {
  const campus = await makeCampus(db);
  const user = await makeUser(db, { name: "DEMO retained student" });
  const student = await makeStudent(db, campus.id, {
    userId: user.id,
    status: "inactive",
    phone: "+919876543210",
    deactivatedAt: new Date("2024-12-04T03:00:00Z"),
    ...overrides,
  });
  await db.insert(schema.studentProfile).values({
    studentId: student.id,
    bio: "DEMO contact",
    githubUrl: "https://github.com/demo-retention",
    linkedinUrl: "https://linkedin.com/in/demo-retention",
    resumeUrl: "https://example.test/resume",
    portfolioUrl: "https://example.test",
    otherLinks: [{ label: "DEMO", url: "https://example.test" }],
    shareResumeWithMembers: true,
  });
  const account = await makeExternalAccount(db, student.id);
  return { campus, user, student, account };
}

async function session(db: Executor, userId: string, expiresAt: Date) {
  const [row] = await db
    .insert(schema.session)
    .values({ userId, token: randomUUID(), expiresAt })
    .returning();
  if (!row) throw new Error("Missing DEMO session.");
  return row;
}

describe("maintenance.purge retention", () => {
  it.each(["student_activation", "staff_invite", "set_password"] as const)(
    "purges expired %s tokens at the boundary and preserves unexpired tokens",
    (purpose) =>
      withRollback(async (db) => {
        const fixture = await subject(db, { status: "active", deactivatedAt: null });
        const ids: string[] = [];
        for (const expiresAt of [past, NOW, future]) {
          const [row] = await db
            .insert(schema.activationToken)
            .values({
              purpose,
              tokenHash: randomUUID().replaceAll("-", "").repeat(2),
              expiresAt,
              ...(purpose === "student_activation"
                ? { studentId: fixture.student.id }
                : { userId: fixture.user.id }),
            })
            .returning();
          if (!row) throw new Error("Missing DEMO token.");
          ids.push(row.id);
        }
        const result = await runMaintenancePurge(db, NOW);
        expect(result.activationTokens).toBe(2);
        expect(
          (await db.select({ id: schema.activationToken.id }).from(schema.activationToken)).map(
            (row) => row.id,
          ),
        ).toEqual([ids[2]]);
      }),
  );

  it("purges expired reset/verification values and sessions, including exactly at expiry", () =>
    withRollback(async (db) => {
      const user = await makeUser(db);
      const ids: string[] = [];
      for (const expiresAt of [past, NOW, future]) {
        await db
          .insert(schema.verification)
          .values({ identifier: randomUUID(), value: user.id, expiresAt });
        ids.push((await session(db, user.id, expiresAt)).id);
      }
      const result = await runMaintenancePurge(db, NOW);
      expect(result.verificationTokens).toBe(2);
      expect(result.sessions).toBe(2);
      expect(await db.select().from(schema.verification)).toHaveLength(1);
      expect(
        (await db.select({ id: schema.session.id }).from(schema.session)).map((row) => row.id),
      ).toEqual([ids[2]]);
    }));

  it.each(["students", "academics", "assessments"] as const)(
    "removes %s import row payloads older than 30 days, retaining the job and exact-boundary rows",
    (kind) =>
      withRollback(async (db) => {
        const campus = await makeCampus(db);
        const user = await makeUser(db);
        const createdAt = new Date(NOW.getTime() - 31 * DAY);
        const [job] = await db
          .insert(schema.importJob)
          .values({
            kind,
            campusId: campus.id,
            createdBy: user.id,
            fileName: "DEMO.csv",
            fileSha256: "a".repeat(64),
            createdAt,
            expiresAt: new Date(createdAt.getTime() + DAY),
            retainUntil: future,
          })
          .returning();
        if (!job) throw new Error("Missing DEMO import.");
        const boundary = new Date(NOW.getTime() - 30 * DAY);
        for (const [index, date] of [new Date(boundary.getTime() - 1), boundary, NOW].entries())
          await db.insert(schema.importJobRow).values({
            jobId: job.id,
            rowNo: index + 1,
            action: "create",
            createdAt: date,
            parsed: { email: "demo.retention@students.mirai.test" },
          });
        expect((await runMaintenancePurge(db, NOW)).importRows).toBe(1);
        expect((await db.select().from(schema.importJobRow)).map((row) => row.rowNo)).toEqual([
          2, 3,
        ]);
        expect(await db.select().from(schema.importJob)).toHaveLength(1);
      }),
  );

  it("purges export bytes and snapshots by 24 hours even with a later expiry, preserving recent bytes", () =>
    withRollback(async (db) => {
      const user = await makeUser(db);
      const ids: string[] = [];
      for (const [index, age] of [24 * 60 * 60 * 1000, 1].entries()) {
        const [row] = await db
          .insert(schema.exportJob)
          .values({
            requestedBy: user.id,
            listKey: "students",
            filters: {},
            scope: { audience: "super_admin", campusIds: "all" },
            columns: ["fullName"],
            rowCount: 1,
            containsSensitive: false,
            createdAt: new Date(NOW.getTime() - age),
            expiresAt: new Date(NOW.getTime() + DAY),
            status: index === 0 ? "queued" : "ready",
            document:
              index === 0
                ? {
                    title: "DEMO",
                    scopeLabel: "DEMO",
                    filterLabel: "DEMO",
                    generatedAt: NOW.toISOString(),
                    generatedBy: "DEMO",
                    columns: [{ key: "fullName", header: "Name" }],
                    rows: [["DEMO"]],
                  }
                : null,
            file: index === 1 ? Buffer.from("%PDF-DEMO") : null,
          })
          .returning();
        if (!row) throw new Error("Missing DEMO export.");
        ids.push(row.id);
      }
      expect((await runMaintenancePurge(db, NOW)).exports).toBe(1);
      const rows = await db.select().from(schema.exportJob);
      expect(rows.find((row) => row.id === ids[0])).toMatchObject({
        status: "expired",
        file: null,
        document: null,
      });
      expect(rows.find((row) => row.id === ids[1])?.file).toEqual(Buffer.from("%PDF-DEMO"));
    }));

  it("clears due contacts and disabled login mirrors, preserves IDs/history, and is idempotent", () =>
    withRollback(async (db) => {
      const f = await subject(db);
      const [metrics] = await db
        .insert(schema.codingMetricsCurrent)
        .values({
          studentId: f.student.id,
          platform: "codeforces",
          rating: 1400,
          source: "api",
          asOf: NOW,
        })
        .returning();
      const [historicalAudit] = await db
        .insert(schema.auditLog)
        .values({
          action: "DEMO.history",
          entityType: "student",
          entityId: f.student.id,
          at: new Date("2020-01-01T00:00:00Z"),
        })
        .returning();
      await session(db, f.user.id, future);
      const result = await runMaintenancePurge(db, NOW);
      expect(result.studentContacts).toBe(1);
      expect(result.sessions).toBe(1);
      expect(await db.select().from(schema.codingMetricsCurrent)).toEqual([metrics]);
      expect(
        await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "DEMO.history")),
      ).toEqual([historicalAudit]);
      const [student] = await db
        .select()
        .from(schema.student)
        .where(eq(schema.student.id, f.student.id));
      expect(student).toMatchObject({
        id: f.student.id,
        campusId: f.campus.id,
        rollNo: f.student.rollNo,
        fullName: f.student.fullName,
        status: "inactive",
        phone: null,
        officialEmail: `retained-${f.student.id}@students.invalid`,
      });
      const [profile] = await db.select().from(schema.studentProfile);
      expect(profile).toMatchObject({
        bio: null,
        githubUrl: null,
        linkedinUrl: null,
        resumeUrl: null,
        portfolioUrl: null,
        otherLinks: [],
        shareResumeWithMembers: false,
      });
      const [user] = await db.select().from(schema.user);
      expect(user).toMatchObject({
        id: f.user.id,
        email: `retained-${f.user.id}@accounts.invalid`,
        status: "disabled",
      });
      const [account] = await db.select().from(schema.externalAccount);
      expect(account).toMatchObject({
        id: f.account.id,
        studentId: f.student.id,
        active: false,
        platformUserId: null,
        profileUrl: `https://retained.invalid/account/${f.account.id}`,
      });
      expect(await db.select().from(schema.session)).toHaveLength(0);
      expect((await runMaintenancePurge(db, NOW)).studentContacts).toBe(0);
      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "maintenance.purge"));
      expect(audits).toHaveLength(2);
      expect(audits[0]).toMatchObject({
        actorUserId: null,
        actorRoles: ["maintenance.purge"],
        entityType: "retention",
        meta: { studentContacts: 1, deactivatedContactYears: 2 },
      });
      const encoded = JSON.stringify(audits);
      expect(encoded).not.toContain(f.student.officialEmail);
      expect(encoded).not.toContain(f.student.phone);
    }));

  it.each([
    { status: "active" as const, deactivatedAt: new Date("2020-01-01Z") },
    { status: "inactive" as const, deactivatedAt: new Date("2024-12-04T03:00:00.001Z") },
    { status: "inactive" as const, deactivatedAt: null },
  ])("preserves contacts outside the deactivation predicate: %j", (state) =>
    withRollback(async (db) => {
      const f = await subject(db, state);
      expect((await runMaintenancePurge(db, NOW)).studentContacts).toBe(0);
      const [row] = await db.select().from(schema.student);
      expect(row?.officialEmail).toBe(f.student.officialEmail);
      expect(row?.phone).toBe(f.student.phone);
    }),
  );

  it("uses the configured years, fails closed on invalid settings before deletion, and preserves operational staff identity", () =>
    withRollback(async (db) => {
      const f = await subject(db);
      expect(await getSetting(db, "retention.deactivatedContactYears")).toBe(2);
      await setSetting(db, "retention.deactivatedContactYears", 3);
      expect((await runMaintenancePurge(db, NOW)).studentContacts).toBe(0);
      await setSetting(db, "retention.deactivatedContactYears", 1);
      await db.insert(schema.roleAssignment).values({ userId: f.user.id, role: "super_admin" });
      await session(db, f.user.id, future);
      expect((await runMaintenancePurge(db, NOW)).studentContacts).toBe(1);
      const [user] = await db.select().from(schema.user);
      expect(user?.email).toBe(f.user.email);
      expect(user?.status).toBe("active");
      expect(await db.select().from(schema.session)).toHaveLength(1);
      await db
        .insert(schema.verification)
        .values({ identifier: randomUUID(), value: "DEMO", expiresAt: past });
      await db
        .update(schema.systemSetting)
        .set({ value: 0 })
        .where(eq(schema.systemSetting.key, "retention.deactivatedContactYears"));
      await expect(runMaintenancePurge(db, NOW)).rejects.toThrow(/invalid/);
      expect(await db.select().from(schema.verification)).toHaveLength(1);
    }));

  it("clears disabled granted accounts and revisits a previously retained identity after grant revocation", () =>
    withRollback(async (db) => {
      const f = await subject(db);
      const [grant] = await db
        .insert(schema.roleAssignment)
        .values({
          userId: f.user.id,
          role: "super_admin",
          grantedAt: new Date("2024-01-01T00:00:00Z"),
        })
        .returning();
      if (!grant) throw new Error("Missing DEMO grant.");
      expect((await runMaintenancePurge(db, NOW)).studentContacts).toBe(1);
      expect((await db.select().from(schema.user))[0]?.email).toBe(f.user.email);
      expect((await runMaintenancePurge(db, NOW)).studentContacts).toBe(0);
      await db
        .update(schema.roleAssignment)
        .set({ revokedAt: NOW, revokedBy: f.user.id })
        .where(eq(schema.roleAssignment.id, grant.id));
      expect((await runMaintenancePurge(db, NOW)).studentContacts).toBe(1);
      expect((await db.select().from(schema.user))[0]?.email).toBe(
        `retained-${f.user.id}@accounts.invalid`,
      );
      const disabled = await subject(db);
      await db
        .insert(schema.roleAssignment)
        .values({ userId: disabled.user.id, role: "super_admin" });
      await db
        .update(schema.user)
        .set({ status: "disabled" })
        .where(eq(schema.user.id, disabled.user.id));
      expect((await runMaintenancePurge(db, NOW)).studentContacts).toBe(1);
      const [row] = await db.select().from(schema.user).where(eq(schema.user.id, disabled.user.id));
      expect(row?.email).toBe(`retained-${disabled.user.id}@accounts.invalid`);
    }));

  it("rolls back deletions and contact clearing when the final audit fails", () =>
    withRollback(async (db) => {
      const fixture = await subject(db);
      await db
        .insert(schema.verification)
        .values({ identifier: randomUUID(), value: "DEMO", expiresAt: past });
      const spy = vi
        .spyOn(audit, "writeAudit")
        .mockRejectedValueOnce(new Error("DEMO audit unavailable"));
      try {
        await expect(runMaintenancePurge(db, NOW)).rejects.toThrow("DEMO audit unavailable");
      } finally {
        spy.mockRestore();
      }
      expect(await db.select().from(schema.verification)).toHaveLength(1);
      const [student] = await db.select().from(schema.student);
      expect(student?.officialEmail).toBe(fixture.student.officialEmail);
      expect(student?.phone).toBe(fixture.student.phone);
    }));

  it("registers a strict, exclusive daily IST job and clamps leap-year anniversaries", () => {
    expect(JOB_QUEUES).toContain("maintenance.purge");
    expect(maintenancePurgeJob.schedule).toEqual({
      cron: "15 3 * * *",
      data: { kind: "retention" },
    });
    expect(maintenancePurgeJob.schema.safeParse({ kind: "retention", years: 0 }).success).toBe(
      false,
    );
    expect(contactRetentionCutoff(new Date("2024-02-29T12:34:56Z"), 1).toISOString()).toBe(
      "2023-02-28T12:34:56.000Z",
    );
  });
});
