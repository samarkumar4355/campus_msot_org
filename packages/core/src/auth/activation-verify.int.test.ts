/**
 * Integration tests for Prompt 6.3: activation verification (roll-number check, account creation,
 * single-use tokens, attempt cap, audit) against the `_test` database.
 */
import { randomBytes, randomUUID } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, withTransaction, type Executor } from "@campus-msot/db";
import { makeCampus, makeStudent } from "@campus-msot/db/test-fixtures";
import { testDb, testOwnerPool, withRollback } from "@campus-msot/db/test-harness";

import { createLogger } from "../log";
import { hashOneTimeToken } from "./bootstrap";
import {
  ACTIVATION_POLICY,
  createAuth,
  isStudentActivationTokenValid,
  verifyStudentActivation,
} from "./index";

const SECRET = randomBytes(32).toString("base64");
const BASE_URL = "http://localhost:3000";
const PASSWORD = "activation-pass-123";
const silent = createLogger({ name: "activation-verify-int-test", level: "silent" });

async function seedInvitedStudentWithToken(
  db: Executor,
  options: { expiresAt?: Date; rollNo?: string } = {},
) {
  const campus = await makeCampus(db);
  const email = `verify.${randomUUID().slice(0, 8)}@students.mirai.test`;
  const student = await makeStudent(db, campus.id, {
    officialEmail: email,
    fullName: "DEMO Verify Student",
    rollNo: options.rollNo ?? `DEMO-${randomUUID().slice(0, 6).toUpperCase()}`,
    status: "invited",
    userId: null,
  });
  const rawToken = randomBytes(32).toString("base64url");
  const [token] = await db
    .insert(schema.activationToken)
    .values({
      purpose: "student_activation",
      tokenHash: hashOneTimeToken(rawToken),
      studentId: student.id,
      userId: null,
      expiresAt: options.expiresAt ?? new Date(Date.now() + ACTIVATION_POLICY.expiresInMs),
    })
    .returning();
  return { campus, student, email, rawToken, token: token! };
}

function verify(
  db: Executor,
  input: { token: string; rollNo: string; newPassword?: string; now?: Date },
) {
  return verifyStudentActivation(db, {
    token: input.token,
    rollNo: input.rollNo,
    newPassword: input.newPassword ?? PASSWORD,
    ip: "198.51.100.60",
    userAgent: "vitest",
    requestId: "req-activation-verify",
    secret: SECRET,
    ...(input.now ? { now: input.now } : {}),
  });
}

describe("P6-AC-3 activation verification", () => {
  it("success: creates a verified user + credential, links and activates the student, burns the token, audits", () =>
    withRollback(async (db) => {
      const { student, email, rawToken, token } = await seedInvitedStudentWithToken(db);
      expect(await isStudentActivationTokenValid(db, rawToken)).toBe(true);

      // Roll number is normalised (trim, case-insensitive) before the constant-time compare.
      const result = await verify(db, {
        token: rawToken,
        rollNo: `  ${student.rollNo.toLowerCase()} `,
      });
      expect(result.status).toBe("verified");
      if (result.status !== "verified") return;
      expect(result.email).toBe(email);

      const [user] = await db.select().from(schema.user).where(eq(schema.user.id, result.userId));
      expect(user?.emailVerified).toBe(true);
      expect(user?.status).toBe("active");

      const [account] = await db
        .select()
        .from(schema.account)
        .where(eq(schema.account.userId, result.userId));
      expect(account?.providerId).toBe("credential");
      expect(account?.password).toBeTruthy();
      expect(account?.password).not.toContain(PASSWORD);

      const [linked] = await db
        .select()
        .from(schema.student)
        .where(eq(schema.student.id, student.id));
      expect(linked?.userId).toBe(result.userId);
      expect(linked?.status).toBe("active");
      expect(linked?.activatedAt).toBeInstanceOf(Date);

      const [usedToken] = await db
        .select()
        .from(schema.activationToken)
        .where(eq(schema.activationToken.id, token.id));
      expect(usedToken?.usedAt).toBeInstanceOf(Date);
      expect(await isStudentActivationTokenValid(db, rawToken)).toBe(false);

      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.action, "auth.activate"),
            eq(schema.auditLog.entityId, student.id),
          ),
        );
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(audits[0]?.meta)).not.toContain(email);

      // The new credential works with the documented sign-in API on the normal (sign-up disabled) instance.
      const auth = createAuth({
        db,
        secret: SECRET,
        baseURL: BASE_URL,
        nodeEnv: "test",
        logger: silent,
      });
      const signIn = await auth.api.signInEmail({ body: { email, password: PASSWORD } });
      expect(signIn.user.id).toBe(result.userId);
    }));

  it("a wrong roll number five times burns the token; the correct one then fails", () =>
    withRollback(async (db) => {
      const { student, rawToken, token } = await seedInvitedStudentWithToken(db);

      for (let attempt = 1; attempt <= 4; attempt += 1) {
        expect(await verify(db, { token: rawToken, rollNo: "WRONG-ROLL" })).toEqual({
          status: "invalid",
          reason: "wrong_roll_no",
        });
      }
      expect(await verify(db, { token: rawToken, rollNo: "WRONG-ROLL" })).toEqual({
        status: "invalid",
        reason: "burned",
      });

      const [burned] = await db
        .select()
        .from(schema.activationToken)
        .where(eq(schema.activationToken.id, token.id));
      expect(burned?.attempts).toBe(5);
      expect(burned?.usedAt).toBeInstanceOf(Date);

      expect(await verify(db, { token: rawToken, rollNo: student.rollNo })).toEqual({
        status: "invalid",
        reason: "invalid_token",
      });
      const [unchanged] = await db
        .select()
        .from(schema.student)
        .where(eq(schema.student.id, student.id));
      expect(unchanged?.status).toBe("invited");
      expect(unchanged?.userId).toBeNull();
    }));

  it("rejects an expired token without creating a user", () =>
    withRollback(async (db) => {
      const { student, email, rawToken } = await seedInvitedStudentWithToken(db, {
        expiresAt: new Date(Date.now() - 1_000),
      });
      expect(await isStudentActivationTokenValid(db, rawToken)).toBe(false);
      expect(await verify(db, { token: rawToken, rollNo: student.rollNo })).toEqual({
        status: "invalid",
        reason: "invalid_token",
      });
      const users = await db.select().from(schema.user).where(eq(schema.user.email, email));
      expect(users).toHaveLength(0);
    }));

  it("rejects a reused token after a successful activation", () =>
    withRollback(async (db) => {
      const { student, rawToken } = await seedInvitedStudentWithToken(db);
      expect((await verify(db, { token: rawToken, rollNo: student.rollNo })).status).toBe(
        "verified",
      );
      expect(await verify(db, { token: rawToken, rollNo: student.rollNo })).toEqual({
        status: "invalid",
        reason: "invalid_token",
      });
    }));

  it("never links an address that already belongs to another account", () =>
    withRollback(async (db) => {
      const { student, email, rawToken } = await seedInvitedStudentWithToken(db);
      await db.insert(schema.user).values({ email, name: "Existing staff", emailVerified: true });
      expect(await verify(db, { token: rawToken, rollNo: student.rollNo })).toEqual({
        status: "invalid",
        reason: "invalid_token",
      });
      const [unchanged] = await db
        .select()
        .from(schema.student)
        .where(eq(schema.student.id, student.id));
      expect(unchanged?.userId).toBeNull();
    }));

  it("race: two concurrent submissions of the same token create exactly one user", async () => {
    const db = testDb();
    const seeded = await withTransaction(db, (tx) => seedInvitedStudentWithToken(tx));
    try {
      const results = await Promise.all([
        withTransaction(db, (tx) =>
          verify(tx, { token: seeded.rawToken, rollNo: seeded.student.rollNo }),
        ),
        withTransaction(db, (tx) =>
          verify(tx, { token: seeded.rawToken, rollNo: seeded.student.rollNo }),
        ),
      ]);
      expect(results.filter((r) => r.status === "verified")).toHaveLength(1);
      expect(results.filter((r) => r.status === "invalid")).toHaveLength(1);

      const users = await db.select().from(schema.user).where(eq(schema.user.email, seeded.email));
      expect(users).toHaveLength(1);
    } finally {
      // Committed rows: remove exactly what this test created (owner connection; audit_log is
      // insert-only for campus_app).
      const users = await db
        .select({ id: schema.user.id })
        .from(schema.user)
        .where(eq(schema.user.email, seeded.email));
      const userIds = users.map((u) => u.id);
      const owner = testOwnerPool();
      await owner.query("DELETE FROM audit_log WHERE entity_id = $1", [seeded.student.id]);
      await owner.query("DELETE FROM activation_token WHERE id = $1", [seeded.token.id]);
      await owner.query("DELETE FROM student WHERE id = $1", [seeded.student.id]);
      if (userIds.length > 0) {
        await db.delete(schema.account).where(inArray(schema.account.userId, userIds));
        await db.delete(schema.user).where(inArray(schema.user.id, userIds));
      }
      await owner.query("DELETE FROM campus WHERE id = $1", [seeded.campus.id]);
    }
  });
});
