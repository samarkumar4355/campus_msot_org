// Prompt 7.3 integration tests: every assignment constraint path, AC-ROLE-04 (revoke keeps the
// student), AC-ROLE-08 (one active grant; no self-changes), staff disable + session revoke, the
// staff-domain rule and its audited exception, and the staff-invite accept lifecycle.
import { randomBytes } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { makeCampus, makeStudent, makeUser } from "@campus-msot/db/test-fixtures";
import { expectPgError, withRollback } from "@campus-msot/db/test-harness";

import { acceptStaffInvite, createAuth, getStaffInvite, InvalidStaffInviteError } from "../auth";
import { ForbiddenError } from "../authz";
import { createLogger } from "../log";
import { MailDeliveryError, type Mailer, type SendMailInput } from "../mail";
import {
  assignStudentAdmin,
  changeAdminTitle,
  countLiveStaffInvites,
  inviteStaffAdmin,
  revokeAdminGrant,
} from "./hq-admins";
import { RuleViolationError } from "./rules";

function fakeMailer(fail = false): Mailer & { sent: SendMailInput[] } {
  const sent: SendMailInput[] = [];
  return {
    sent,
    defaultFrom: "hq@mirai.test",
    sendMail(input) {
      if (fail) return Promise.reject(new MailDeliveryError("smtp down"));
      sent.push(input);
      return Promise.resolve({ messageId: "m", accepted: [input.to], rejected: [] });
    },
  };
}

function testAuth(db: Executor) {
  return createAuth({
    db,
    secret: randomBytes(32).toString("base64"),
    baseURL: "http://localhost:3000",
    nodeEnv: "development",
    logger: createLogger({ name: "hq-admins-test", level: "silent" }),
  });
}

async function expectRule(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, `expected rule ${code}`).toBeInstanceOf(RuleViolationError);
  expect((error as RuleViolationError).code).toBe(code);
}

/** An activated, active student of `campusId` (user + roster row). */
async function activatedStudent(db: Executor, campusId: string) {
  const u = await makeUser(db, { status: "active", emailVerified: true });
  const s = await makeStudent(db, campusId, {
    status: "active",
    userId: u.id,
    officialEmail: u.email,
  });
  return { user: u, student: s };
}

async function setup(db: Executor) {
  const hq = await makeUser(db, { status: "active", emailVerified: true });
  const campusA = await makeCampus(db);
  const campusB = await makeCampus(db);
  await db
    .insert(schema.allowedEmailDomain)
    .values({ domain: "staff.hqtest.test", kind: "staff", active: true })
    .onConflictDoNothing();
  return { hq, campusA, campusB };
}

describe("assign a student (President / VP)", () => {
  it("assigns an active student of the same campus and rejects every constraint path", () =>
    withRollback(async (db) => {
      const { hq, campusA, campusB } = await setup(db);
      const { user: presUser, student: pres } = await activatedStudent(db, campusA.id);

      const grant = await assignStudentAdmin(db, {
        actorUserId: hq.id,
        campusId: campusA.id,
        studentId: pres.id,
        title: "president",
        note: null,
      });
      expect(grant).toMatchObject({
        userId: presUser.id,
        campusId: campusA.id,
        title: "president",
      });

      // One active grant per user (AC-ROLE-08): same campus → change title; other campus → revoke first.
      await expectRule(
        assignStudentAdmin(db, {
          actorUserId: hq.id,
          campusId: campusA.id,
          studentId: pres.id,
          title: "vice_president",
          note: null,
        }),
        "grant_exists_same_campus",
      );
      // A student of another campus is rejected.
      const { student: other } = await activatedStudent(db, campusB.id);
      await expectRule(
        assignStudentAdmin(db, {
          actorUserId: hq.id,
          campusId: campusA.id,
          studentId: other.id,
          title: "president",
          note: null,
        }),
        "grant_student_other_campus",
      );
      // Not activated, inactive.
      const notActivated = await makeStudent(db, campusA.id, { status: "active" });
      await expectRule(
        assignStudentAdmin(db, {
          actorUserId: hq.id,
          campusId: campusA.id,
          studentId: notActivated.id,
          title: "president",
          note: null,
        }),
        "grant_student_no_account",
      );
      const { student: inactive } = await activatedStudent(db, campusA.id);
      await db
        .update(schema.student)
        .set({ status: "inactive" })
        .where(eq(schema.student.id, inactive.id));
      await expectRule(
        assignStudentAdmin(db, {
          actorUserId: hq.id,
          campusId: campusA.id,
          studentId: inactive.id,
          title: "president",
          note: null,
        }),
        "grant_student_inactive",
      );
      // Archived campus.
      const archived = await makeCampus(db, { status: "archived" });
      await expectRule(
        assignStudentAdmin(db, {
          actorUserId: hq.id,
          campusId: archived.id,
          studentId: pres.id,
          title: "president",
          note: null,
        }),
        "grant_campus_archived",
      );
      // Self-protection.
      const { user: selfUser, student: selfStudent } = await activatedStudent(db, campusA.id);
      await expect(
        assignStudentAdmin(db, {
          actorUserId: selfUser.id,
          campusId: campusA.id,
          studentId: selfStudent.id,
          title: "president",
          note: null,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    }));

  it("the database itself refuses a second active campus-admin grant (partial unique index)", () =>
    withRollback(async (db) => {
      const { campusA, campusB } = await setup(db);
      const u = await makeUser(db);
      await db
        .insert(schema.roleAssignment)
        .values({ userId: u.id, role: "campus_admin", campusId: campusA.id, title: "other" });
      await expectPgError(
        db,
        (sp) =>
          sp
            .insert(schema.roleAssignment)
            .values({ userId: u.id, role: "campus_admin", campusId: campusB.id, title: "other" }),
        { code: "23505", constraint: "role_assignment_one_active_campus_admin_idx" },
      );
    }));
});

describe("revoke (AC-ROLE-04) and change title", () => {
  it("revoking a President keeps the student account, profile and sessions; a new grant elsewhere then works", () =>
    withRollback(async (db) => {
      const { hq, campusA } = await setup(db);
      const { user: presUser, student: pres } = await activatedStudent(db, campusA.id);
      await db.insert(schema.studentProfile).values({ studentId: pres.id, bio: "DEMO bio" });
      await db.insert(schema.session).values({
        token: randomBytes(16).toString("hex"),
        userId: presUser.id,
        expiresAt: new Date(Date.now() + 3_600_000),
      });
      const grant = await assignStudentAdmin(db, {
        actorUserId: hq.id,
        campusId: campusA.id,
        studentId: pres.id,
        title: "president",
        note: null,
      });

      const result = await revokeAdminGrant(db, {
        actorUserId: hq.id,
        grantId: grant.grantId,
        reason: "term ended",
      });
      expect(result).toMatchObject({ userDisabled: false, sessionsRevoked: 0 });
      const [u] = await db.select().from(schema.user).where(eq(schema.user.id, presUser.id));
      const [s] = await db.select().from(schema.student).where(eq(schema.student.id, pres.id));
      const [p] = await db
        .select()
        .from(schema.studentProfile)
        .where(eq(schema.studentProfile.studentId, pres.id));
      expect(u?.status).toBe("active");
      expect(s).toMatchObject({ status: "active", userId: presUser.id });
      expect(p?.bio).toBe("DEMO bio");
      const sessions = await db
        .select()
        .from(schema.session)
        .where(eq(schema.session.userId, presUser.id));
      expect(sessions).toHaveLength(1);
      const [row] = await db
        .select()
        .from(schema.roleAssignment)
        .where(eq(schema.roleAssignment.id, grant.grantId));
      expect(row).toMatchObject({ revokedBy: hq.id, reason: "term ended" });
      expect(row?.revokedAt).toBeInstanceOf(Date);

      // Revoked twice → 404; the history row stays.
      await expect(
        revokeAdminGrant(db, { actorUserId: hq.id, grantId: grant.grantId, reason: "again" }),
      ).rejects.toThrow(/not found/);
      // After revocation a new grant can be made (one ACTIVE grant per user).
      const again = await assignStudentAdmin(db, {
        actorUserId: hq.id,
        campusId: campusA.id,
        studentId: pres.id,
        title: "vice_president",
        note: null,
      });
      expect(again.title).toBe("vice_president");
    }));

  it("revoking a staff admin's last grant disables the account, signs it out and kills invite links", () =>
    withRollback(async (db) => {
      const { hq, campusA } = await setup(db);
      const mailer = fakeMailer();
      const invite = await inviteStaffAdmin(db, {
        actorUserId: hq.id,
        campusId: campusA.id,
        email: "Manager.One@staff.hqtest.test",
        name: "DEMO Manager",
        title: "campus_manager",
        domainException: false,
        exceptionReason: null,
        mfaRequired: false,
        mailer,
      });
      expect(await countLiveStaffInvites(db, invite.userId)).toBe(1);
      await db.insert(schema.session).values({
        token: randomBytes(16).toString("hex"),
        userId: invite.userId,
        expiresAt: new Date(Date.now() + 3_600_000),
      });
      const result = await revokeAdminGrant(db, {
        actorUserId: hq.id,
        grantId: invite.grantId,
        reason: "left the college",
      });
      expect(result).toMatchObject({ userDisabled: false, sessionsRevoked: 1, invitesRevoked: 1 });
      expect(await countLiveStaffInvites(db, invite.userId)).toBe(0);
      const [u] = await db
        .select({ status: schema.user.status })
        .from(schema.user)
        .where(eq(schema.user.id, invite.userId));
      expect(u?.status).toBe("disabled"); // invited accounts start disabled and stay so

      // An accepted (active) staff account is disabled on revoke.
      const active = await makeUser(db, {
        status: "active",
        email: "manager.two@staff.hqtest.test",
      });
      const granted = await inviteStaffAdmin(db, {
        actorUserId: hq.id,
        campusId: campusA.id,
        email: active.email,
        name: "DEMO Manager Two",
        title: "faculty_coordinator",
        domainException: false,
        exceptionReason: null,
        mfaRequired: false,
        mailer,
      });
      expect(granted.mode).toBe("granted");
      const r2 = await revokeAdminGrant(db, {
        actorUserId: hq.id,
        grantId: granted.grantId,
        reason: "role ended",
      });
      expect(r2.userDisabled).toBe(true);
      const [u2] = await db
        .select({ status: schema.user.status })
        .from(schema.user)
        .where(eq(schema.user.id, active.id));
      expect(u2?.status).toBe("disabled");
    }));

  it("title changes respect the student/staff title sets and refuse self-changes", () =>
    withRollback(async (db) => {
      const { hq, campusA } = await setup(db);
      const { student: pres } = await activatedStudent(db, campusA.id);
      const studentGrant = await assignStudentAdmin(db, {
        actorUserId: hq.id,
        campusId: campusA.id,
        studentId: pres.id,
        title: "president",
        note: null,
      });
      await expectRule(
        changeAdminTitle(db, {
          actorUserId: hq.id,
          grantId: studentGrant.grantId,
          title: "campus_manager",
        }),
        "grant_title_kind",
      );
      await expectRule(
        changeAdminTitle(db, {
          actorUserId: hq.id,
          grantId: studentGrant.grantId,
          title: "president",
        }),
        "grant_title_unchanged",
      );
      const changed = await changeAdminTitle(db, {
        actorUserId: hq.id,
        grantId: studentGrant.grantId,
        title: "vice_president",
      });
      expect(changed).toMatchObject({
        before: { title: "president" },
        after: { title: "vice_president" },
      });
      await expect(
        changeAdminTitle(db, {
          actorUserId: studentGrant.userId,
          grantId: studentGrant.grantId,
          title: "other",
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        revokeAdminGrant(db, {
          actorUserId: studentGrant.userId,
          grantId: studentGrant.grantId,
          reason: "self",
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    }));
});

describe("staff invites (plan.md §10.1 item 5)", () => {
  it("requires an allowed staff domain or an explicit exception with a reason", () =>
    withRollback(async (db) => {
      const { hq, campusA } = await setup(db);
      const mailer = fakeMailer();
      const base = {
        actorUserId: hq.id,
        campusId: campusA.id,
        name: "DEMO Outsider",
        title: "campus_manager" as const,
        mfaRequired: false,
        mailer,
      };
      await expectRule(
        inviteStaffAdmin(db, {
          ...base,
          email: "x@outside.example.test",
          domainException: false,
          exceptionReason: null,
        }),
        "grant_staff_domain",
      );
      await expectRule(
        inviteStaffAdmin(db, {
          ...base,
          email: "x@outside.example.test",
          domainException: true,
          exceptionReason: "short",
        }),
        "grant_exception_reason",
      );
      const result = await inviteStaffAdmin(db, {
        ...base,
        email: "x@outside.example.test",
        domainException: true,
        exceptionReason: "Visiting faculty lead, approved by HQ.",
      });
      expect(result).toMatchObject({
        mode: "invited",
        createdUser: true,
        domainAllowed: false,
        domainException: true,
      });
      expect(mailer.sent).toHaveLength(1);
      expect(mailer.sent[0]).toMatchObject({
        to: "x@outside.example.test",
        template: "staff_invite",
      });
      expect(mailer.sent[0]?.text).toMatch(/\/staff\/accept\?token=/);
      const [u] = await db.select().from(schema.user).where(eq(schema.user.id, result.userId));
      expect(u).toMatchObject({ status: "disabled", emailVerified: false });
      // Only the hash is stored (64 hex characters), with a 7-day expiry.
      const [token] = await db
        .select()
        .from(schema.activationToken)
        .where(
          and(
            eq(schema.activationToken.userId, result.userId),
            isNull(schema.activationToken.usedAt),
          ),
        );
      expect(token?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(token?.purpose).toBe("staff_invite");
      const days = (token!.expiresAt.getTime() - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(6.9);
      expect(days).toBeLessThanOrEqual(7);
    }));

  it("refuses an active student's address, a holder of another grant, and rolls back when mail fails", () =>
    withRollback(async (db) => {
      const { hq, campusA, campusB } = await setup(db);
      const base = {
        actorUserId: hq.id,
        name: "DEMO",
        title: "campus_manager" as const,
        mfaRequired: false,
        domainException: true,
        exceptionReason: "Synthetic test exception.",
      };
      const { user: stu } = await activatedStudent(db, campusA.id);
      await expectRule(
        inviteStaffAdmin(db, {
          ...base,
          campusId: campusA.id,
          email: stu.email,
          mailer: fakeMailer(),
        }),
        "grant_staff_is_student",
      );
      const first = await inviteStaffAdmin(db, {
        ...base,
        campusId: campusA.id,
        email: "dup@staff.hqtest.test",
        mailer: fakeMailer(),
      });
      await expectRule(
        inviteStaffAdmin(db, {
          ...base,
          campusId: campusB.id,
          email: "dup@staff.hqtest.test",
          mailer: fakeMailer(),
        }),
        "grant_exists_other_campus",
      );
      void first;
      // Mail failure → RuleViolation; the caller's transaction then rolls everything back.
      await expectRule(
        db.transaction(async (sp) =>
          inviteStaffAdmin(sp, {
            ...base,
            campusId: campusB.id,
            email: "nomail@staff.hqtest.test",
            mailer: fakeMailer(true),
          }),
        ),
        "grant_mail_failed",
      );
      const leftovers = await db
        .select()
        .from(schema.user)
        .where(eq(schema.user.email, "nomail@staff.hqtest.test"));
      expect(leftovers).toHaveLength(0);
    }));

  it("accepting sets the password, activates the account once, and dead links stay dead", () =>
    withRollback(async (db) => {
      const { hq, campusA } = await setup(db);
      const mailer = fakeMailer();
      const auth = testAuth(db);
      const invite = await inviteStaffAdmin(db, {
        actorUserId: hq.id,
        campusId: campusA.id,
        email: "accept.me@staff.hqtest.test",
        name: "DEMO Accept",
        title: "campus_manager",
        domainException: false,
        exceptionReason: null,
        mfaRequired: true,
        mailer,
      });
      const rawToken = decodeURIComponent(/token=([^\s]+)/.exec(mailer.sent[0]!.text)![1]!);
      expect(mailer.sent[0]?.text).toMatch(/authenticator app/);
      expect(await getStaffInvite(db, rawToken)).toMatchObject({
        email: "accept.me@staff.hqtest.test",
        title: "campus_manager",
      });

      await expect(
        acceptStaffInvite(
          db,
          { token: rawToken, name: "DEMO Accepted", newPassword: "short" },
          auth,
        ),
      ).rejects.toBeInstanceOf(RangeError);
      const accepted = await acceptStaffInvite(
        db,
        { token: rawToken, name: "DEMO Accepted", newPassword: "accepted-pass-2026" },
        auth,
      );
      expect(accepted.userId).toBe(invite.userId);
      const [u] = await db.select().from(schema.user).where(eq(schema.user.id, invite.userId));
      expect(u).toMatchObject({ status: "active", emailVerified: true, name: "DEMO Accepted" });
      const [account] = await db
        .select()
        .from(schema.account)
        .where(eq(schema.account.userId, invite.userId));
      expect(account?.providerId).toBe("credential");
      expect(account?.password).toBeTruthy();
      // Single use.
      await expect(
        acceptStaffInvite(
          db,
          { token: rawToken, name: "x", newPassword: "accepted-pass-2026" },
          auth,
        ),
      ).rejects.toBeInstanceOf(InvalidStaffInviteError);

      // A withdrawn invite (grant revoked) and an expired invite are invalid.
      const second = await inviteStaffAdmin(db, {
        actorUserId: hq.id,
        campusId: campusA.id,
        email: "withdrawn@staff.hqtest.test",
        name: "DEMO Withdrawn",
        title: "other",
        domainException: false,
        exceptionReason: null,
        mfaRequired: false,
        mailer,
      });
      const secondToken = decodeURIComponent(/token=([^\s]+)/.exec(mailer.sent[1]!.text)![1]!);
      await revokeAdminGrant(db, {
        actorUserId: hq.id,
        grantId: second.grantId,
        reason: "changed plans",
      });
      expect(await getStaffInvite(db, secondToken)).toBeNull();
      await expect(
        acceptStaffInvite(
          db,
          { token: secondToken, name: "x", newPassword: "accepted-pass-2026" },
          auth,
        ),
      ).rejects.toBeInstanceOf(InvalidStaffInviteError);

      const third = await inviteStaffAdmin(db, {
        actorUserId: hq.id,
        campusId: campusA.id,
        email: "expired@staff.hqtest.test",
        name: "DEMO Expired",
        title: "other",
        domainException: false,
        exceptionReason: null,
        mfaRequired: false,
        mailer,
      });
      const thirdToken = decodeURIComponent(/token=([^\s]+)/.exec(mailer.sent[2]!.text)![1]!);
      await db
        .update(schema.activationToken)
        .set({ expiresAt: new Date(Date.now() - 1000), createdAt: new Date(Date.now() - 10_000) })
        .where(eq(schema.activationToken.userId, third.userId));
      expect(await getStaffInvite(db, thirdToken)).toBeNull();
    }));
});
