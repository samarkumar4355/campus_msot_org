/**
 * Identity schema constraints (Prompt 4.2; plan.md §9.4): role_assignment, activation_token,
 * student.user_id and system_setting.updated_by. Every test runs in a rolled-back transaction as
 * `campus_app`, the runtime role.
 */
import { createHash } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { activationToken, roleAssignment, student, systemSetting } from "../src/schema";
import { makeCampus, makeStudent, makeUser } from "./fixtures";
import { expectPgError, testOwnerPool, withRollback, type Executor } from "./harness";

const UNIQUE = "23505";
const CHECK = "23514";
const FOREIGN_KEY = "23503";
const BAD_ENUM = "22P02";
const DENIED = "42501";

const tokenHash = (seed: string) => createHash("sha256").update(seed).digest("hex");

const grant = (db: Executor, values: typeof roleAssignment.$inferInsert) =>
  db.insert(roleAssignment).values(values).returning();

// ---------------------------------------------------------------------------------------------
describe("role_assignment CHECK (role = 'campus_admin') = (campus_id IS NOT NULL)", () => {
  it("accepts a campus_admin with a campus and a super_admin without one", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const u = await makeUser(db);
      const [admin] = await grant(db, {
        userId: u.id,
        role: "campus_admin",
        campusId: c.id,
        title: "president",
      });
      const [sa] = await grant(db, { userId: u.id, role: "super_admin" });
      expect(admin?.campusId).toBe(c.id);
      expect(sa?.campusId).toBeNull();
    }));

  it("rejects a campus_admin without a campus", () =>
    withRollback(async (db) => {
      const u = await makeUser(db);
      await expectPgError(
        db,
        (sp) => grant(sp, { userId: u.id, role: "campus_admin", title: "campus_manager" }),
        { code: CHECK, constraint: "role_assignment_campus_scope_check" },
      );
    }));

  it("rejects a global grant (super_admin, content_editor) that names a campus", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const u = await makeUser(db);
      for (const role of ["super_admin", "content_editor"] as const) {
        await expectPgError(db, (sp) => grant(sp, { userId: u.id, role, campusId: c.id }), {
          code: CHECK,
          constraint: "role_assignment_campus_scope_check",
        });
      }
    }));

  it("requires a title on campus_admin grants and forbids it elsewhere", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const u = await makeUser(db);
      await expectPgError(
        db,
        (sp) => grant(sp, { userId: u.id, role: "campus_admin", campusId: c.id }),
        { code: CHECK, constraint: "role_assignment_title_check" },
      );
      await expectPgError(
        db,
        (sp) => grant(sp, { userId: u.id, role: "super_admin", title: "president" }),
        { code: CHECK, constraint: "role_assignment_title_check" },
      );
    }));

  it("rejects an unknown role or title", () =>
    withRollback(async (db) => {
      const u = await makeUser(db);
      await expectPgError(
        db,
        (sp) =>
          sp.execute(
            sql`INSERT INTO role_assignment (id, user_id, role) VALUES (gen_random_uuid(), ${u.id}, 'owner')`,
          ),
        { code: BAD_ENUM },
      );
    }));
});

describe("role_assignment partial unique indexes", () => {
  it("allows at most one active campus_admin grant per user, even on another campus", () =>
    withRollback(async (db) => {
      const a = await makeCampus(db);
      const b = await makeCampus(db);
      const u = await makeUser(db);
      await grant(db, { userId: u.id, role: "campus_admin", campusId: a.id, title: "president" });
      const error = await expectPgError(
        db,
        (sp) => grant(sp, { userId: u.id, role: "campus_admin", campusId: b.id, title: "other" }),
        { code: UNIQUE },
      );
      // Both partial indexes cover this case; either may fire first.
      expect([
        "role_assignment_one_active_campus_admin_idx",
        "role_assignment_active_user_role_idx",
      ]).toContain(error.constraint);
    }));

  it("allows at most one active grant of a role per user (super_admin)", () =>
    withRollback(async (db) => {
      const u = await makeUser(db);
      await grant(db, { userId: u.id, role: "super_admin" });
      await expectPgError(db, (sp) => grant(sp, { userId: u.id, role: "super_admin" }), {
        code: UNIQUE,
        constraint: "role_assignment_active_user_role_idx",
      });
    }));

  it("allows a new grant once the previous one is revoked, keeping the history", () =>
    withRollback(async (db) => {
      const a = await makeCampus(db);
      const b = await makeCampus(db);
      const u = await makeUser(db);
      const by = await makeUser(db);
      const [first] = await grant(db, {
        userId: u.id,
        role: "campus_admin",
        campusId: a.id,
        title: "president",
      });
      await db
        .update(roleAssignment)
        .set({ revokedAt: new Date(), revokedBy: by.id, reason: "term ended" })
        .where(eq(roleAssignment.id, first!.id));
      await grant(db, { userId: u.id, role: "campus_admin", campusId: b.id, title: "other" });
      const rows = await db.select().from(roleAssignment).where(eq(roleAssignment.userId, u.id));
      expect(rows).toHaveLength(2);
      expect(rows.filter((r) => r.revokedAt === null)).toHaveLength(1);
    }));

  it("lets one user hold different roles at once (President who is also Super Admin)", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const u = await makeUser(db);
      await grant(db, { userId: u.id, role: "campus_admin", campusId: c.id, title: "president" });
      await grant(db, { userId: u.id, role: "super_admin" });
      await grant(db, { userId: u.id, role: "content_editor" });
      const rows = await db.select().from(roleAssignment).where(eq(roleAssignment.userId, u.id));
      expect(rows).toHaveLength(3);
    }));

  it("rejects revoked_by without revoked_at, and revoked_at before granted_at", () =>
    withRollback(async (db) => {
      const u = await makeUser(db);
      const by = await makeUser(db);
      await expectPgError(
        db,
        (sp) => grant(sp, { userId: u.id, role: "super_admin", revokedBy: by.id }),
        { code: CHECK, constraint: "role_assignment_revocation_check" },
      );
      await expectPgError(
        db,
        (sp) =>
          grant(sp, {
            userId: u.id,
            role: "super_admin",
            grantedAt: new Date("2026-02-01T00:00:00Z"),
            revokedAt: new Date("2026-01-01T00:00:00Z"),
          }),
        { code: CHECK, constraint: "role_assignment_revocation_check" },
      );
    }));

  it("is never deleted by the runtime role (history stays auditable)", () =>
    withRollback(async (db) => {
      const u = await makeUser(db);
      await grant(db, { userId: u.id, role: "super_admin" });
      await expectPgError(
        db,
        (sp) => sp.delete(roleAssignment).where(eq(roleAssignment.userId, u.id)),
        { code: DENIED },
      );
    }));
});

// ---------------------------------------------------------------------------------------------
describe("activation_token", () => {
  it("stores a student-activation token against the roster row, with a hashed token", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const s = await makeStudent(db, c.id);
      const [row] = await db
        .insert(activationToken)
        .values({
          purpose: "student_activation",
          tokenHash: tokenHash("a"),
          studentId: s.id,
          expiresAt: new Date(Date.now() + 30 * 60_000),
        })
        .returning();
      expect(row?.attempts).toBe(0);
      expect(row?.usedAt).toBeNull();
    }));

  it("requires a student for student_activation and a user (no student) for other purposes", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const s = await makeStudent(db, c.id);
      const u = await makeUser(db);
      const expiresAt = new Date(Date.now() + 60_000);
      const bad: Array<typeof activationToken.$inferInsert> = [
        { purpose: "student_activation", tokenHash: tokenHash("1"), expiresAt },
        {
          purpose: "student_activation",
          tokenHash: tokenHash("2"),
          studentId: s.id,
          userId: u.id,
          expiresAt,
        },
        { purpose: "set_password", tokenHash: tokenHash("3"), expiresAt },
        { purpose: "set_password", tokenHash: tokenHash("4"), studentId: s.id, expiresAt },
        { purpose: "staff_invite", tokenHash: tokenHash("5"), studentId: s.id, expiresAt },
      ];
      for (const values of bad) {
        await expectPgError(db, (sp) => sp.insert(activationToken).values(values), {
          code: CHECK,
          constraint: "activation_token_subject_check",
        });
      }
      await db
        .insert(activationToken)
        .values({ purpose: "set_password", tokenHash: tokenHash("6"), userId: u.id, expiresAt });
    }));

  it("accepts only a SHA-256 hex digest as token_hash, and each hash once", () =>
    withRollback(async (db) => {
      const u = await makeUser(db);
      const expiresAt = new Date(Date.now() + 60_000);
      await expectPgError(
        db,
        (sp) =>
          sp
            .insert(activationToken)
            .values({ purpose: "set_password", tokenHash: "plain-token", userId: u.id, expiresAt }),
        { code: CHECK, constraint: "activation_token_token_hash_format_check" },
      );
      const hash = tokenHash("dup");
      await db
        .insert(activationToken)
        .values({ purpose: "set_password", tokenHash: hash, userId: u.id, expiresAt });
      await expectPgError(
        db,
        (sp) =>
          sp
            .insert(activationToken)
            .values({ purpose: "set_password", tokenHash: hash, userId: u.id, expiresAt }),
        { code: UNIQUE, constraint: "activation_token_token_hash_key" },
      );
    }));

  it("rejects a negative attempt count and an unknown purpose", () =>
    withRollback(async (db) => {
      const u = await makeUser(db);
      await expectPgError(
        db,
        (sp) =>
          sp.insert(activationToken).values({
            purpose: "set_password",
            tokenHash: tokenHash("neg"),
            userId: u.id,
            expiresAt: new Date(),
            attempts: -1,
          }),
        { code: CHECK, constraint: "activation_token_attempts_check" },
      );
      await expectPgError(
        db,
        (sp) =>
          sp.execute(
            sql`INSERT INTO activation_token (id, purpose, token_hash, user_id, expires_at)
                VALUES (gen_random_uuid(), 'magic_link', ${tokenHash("x")}, ${u.id}, now())`,
          ),
        { code: BAD_ENUM },
      );
    }));
});

// ---------------------------------------------------------------------------------------------
describe("user, student.user_id and system_setting.updated_by", () => {
  it("keeps emails unique case-insensitively", () =>
    withRollback(async (db) => {
      await makeUser(db, { email: "Same.Person@staff.example.test" });
      await expectPgError(db, (sp) => makeUser(sp, { email: "same.person@STAFF.example.test" }), {
        code: UNIQUE,
        constraint: "user_email_key",
      });
    }));

  it("links at most one student to a user, and only to an existing user", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const u = await makeUser(db);
      const s1 = await makeStudent(db, c.id, { userId: u.id });
      expect(s1.userId).toBe(u.id);
      await expectPgError(db, (sp) => makeStudent(sp, c.id, { userId: u.id }), {
        code: UNIQUE,
        constraint: "student_user_id_key",
      });
      await expectPgError(
        db,
        (sp) =>
          sp
            .update(student)
            .set({ userId: "019a0000-0000-7000-8000-000000000000" })
            .where(eq(student.id, s1.id)),
        { code: FOREIGN_KEY, constraint: "student_user_id_user_id_fk" },
      );
    }));

  it("leaves existing students unlinked (expand-only column)", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const s = await makeStudent(db, c.id);
      expect(s.userId).toBeNull();
    }));

  it("requires system_setting.updated_by to be a real user", () =>
    withRollback(async (db) => {
      await expectPgError(
        db,
        (sp) =>
          sp.insert(systemSetting).values({
            key: "test.fkCheck",
            value: 1,
            updatedBy: "019a0000-0000-7000-8000-000000000001",
          }),
        { code: FOREIGN_KEY, constraint: "system_setting_updated_by_user_id_fk" },
      );
    }));

  it("has an updated_at trigger on every new identity table", async () => {
    const { rows } = await testOwnerPool().query<{ table: string }>(`
      SELECT c.relname AS table
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
       WHERE NOT t.tgisinternal AND t.tgname = c.relname || '_set_updated_at'`);
    const tables = rows.map((r) => r.table);
    for (const t of [
      "user",
      "session",
      "account",
      "verification",
      "two_factor",
      "role_assignment",
      "activation_token",
    ]) {
      expect(tables).toContain(t);
    }
  });
});

describe("runtime role privileges on identity tables", () => {
  it("campus_app has DML on Better Auth tables but no DELETE on role_assignment", async () => {
    const { rows } = await testOwnerPool().query<{ t: string; del: boolean; ins: boolean }>(`
      SELECT t,
             has_table_privilege('campus_app', t, 'DELETE') AS del,
             has_table_privilege('campus_app', t, 'INSERT') AS ins
        FROM unnest(ARRAY['"user"','session','account','verification','two_factor',
                          'role_assignment','activation_token']) AS t`);
    const byTable = Object.fromEntries(rows.map((r) => [r.t, r]));
    for (const t of [
      '"user"',
      "session",
      "account",
      "verification",
      "two_factor",
      "activation_token",
    ]) {
      expect(byTable[t]).toMatchObject({ del: true, ins: true });
    }
    expect(byTable.role_assignment).toMatchObject({ del: false, ins: true });
  });
});
