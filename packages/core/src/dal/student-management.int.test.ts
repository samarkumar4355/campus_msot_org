// Prompt 8.3 integration tests: student CRUD, roll normalization, email domain validation,
// deactivate/reactivate (with admin grant revocation & session revocation), resend activation
// (token + rate limit), HQ-only transfer (single active enrolment invariant), detail & activity.
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import {
  makeBatch,
  makeCampus,
  makeSection,
  makeStudent,
  makeUser,
} from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { FreshAuthRequiredError } from "../auth";
import { ForbiddenError, NotFoundError, scopeFor, type AuthenticatedViewer } from "../authz";
import { MailDeliveryError, type Mailer, type SendMailInput } from "../mail";
import { RuleViolationError } from "./rules";
import {
  createStudent,
  deactivateStudent,
  getStudentDetail,
  listStudentActivity,
  reactivateStudent,
  resendStudentActivation,
  transferStudent,
  updateStudent,
} from "./student-management";

function adminViewer(
  userId: string,
  campusId: string,
  title: "campus_manager" | "president" = "campus_manager",
): AuthenticatedViewer {
  return {
    authenticated: true,
    userId,
    email: `${title}@staff.mirai.test`,
    name: title,
    emailVerified: true,
    twoFactorEnabled: false,
    session: { id: "s1", createdAt: new Date(), lastActiveAt: new Date(), reauthAt: new Date() },
    grants: [{ id: "g1", role: "campus_admin", campusId, title }],
  };
}

function superAdminViewer(userId: string, fresh = true): AuthenticatedViewer {
  return {
    authenticated: true,
    userId,
    email: "sa@hq.mirai.test",
    name: "HQ",
    emailVerified: true,
    twoFactorEnabled: true,
    session: {
      id: "s2",
      createdAt: new Date(),
      lastActiveAt: new Date(),
      reauthAt: fresh ? new Date() : new Date(Date.now() - 20 * 60 * 1000),
    },
    grants: [{ id: "g2", role: "super_admin", campusId: null, title: null }],
  };
}

async function seedFixture(db: Executor) {
  const c1 = await makeCampus(db, {
    slug: "mgmt-c1",
    name: "Mgmt Campus 1",
    settings: { rollNoPattern: "^MGMT-[0-9]{4}$" },
  });
  const c2 = await makeCampus(db, { slug: "mgmt-c2", name: "Mgmt Campus 2" });

  const b1 = await makeBatch(db, c1.id, { startYear: 2026, endYear: 2030, label: "2026–2030" });
  const b1Alt = await makeBatch(db, c1.id, { startYear: 2027, endYear: 2031, label: "2027–2031" });
  const b2 = await makeBatch(db, c2.id, { startYear: 2026, endYear: 2030, label: "2026–2030" });

  const sec1A = await makeSection(db, b1.id, "A");
  const sec1B = await makeSection(db, b1.id, "B");
  const sec2A = await makeSection(db, b2.id, "A");

  await db
    .insert(schema.allowedEmailDomain)
    .values({ domain: "students.mirai.test", kind: "student", active: true })
    .onConflictDoNothing();

  const staffUser = await makeUser(db, {
    name: "Staff CA",
    email: "staff-ca@staff.mirai.test",
    status: "active",
  });
  const presUser = await makeUser(db, {
    name: "Pres CA",
    email: "pres-ca@students.mirai.test",
    status: "active",
  });
  const saUser = await makeUser(db, {
    name: "Super Admin",
    email: "sa-mgmt@hq.mirai.test",
    status: "active",
    twoFactorEnabled: true,
  });

  const targetUser = await makeUser(db, {
    name: "Active Student",
    email: "active.one@students.mirai.test",
    status: "active",
  });
  const activeStu = await makeStudent(db, c1.id, {
    userId: targetUser.id,
    rollNo: "MGMT-0001",
    fullName: "Active One",
    officialEmail: "active.one@students.mirai.test",
    phone: "+919876543210",
    status: "active",
    activatedAt: new Date(),
  });
  await db.insert(schema.studentProfile).values({ studentId: activeStu.id, track: "Systems" });
  await db.insert(schema.enrolment).values({
    studentId: activeStu.id,
    batchId: b1.id,
    sectionId: sec1A.id,
    startsOn: "2026-07-01",
    isActive: true,
    reason: "admission",
  });
  const [activeSession] = await db
    .insert(schema.session)
    .values({
      token: "active-stu-session-token",
      userId: targetUser.id,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    })
    .returning();

  const [studentAdminGrant] = await db
    .insert(schema.roleAssignment)
    .values({
      userId: targetUser.id,
      role: "campus_admin",
      campusId: c1.id,
      title: "vice_president",
    })
    .returning();

  const presStu = await makeStudent(db, c1.id, {
    userId: presUser.id,
    rollNo: "MGMT-0002",
    fullName: "Pres Student",
    officialEmail: "pres-ca@students.mirai.test",
    status: "active",
  });
  await db.insert(schema.studentProfile).values({ studentId: presStu.id });

  const c2Stu = await makeStudent(db, c2.id, {
    rollNo: "C2-001",
    fullName: "Campus Two Student",
    officialEmail: "c2.stu@students.mirai.test",
    status: "invited",
  });

  return {
    c1,
    c2,
    b1,
    b1Alt,
    b2,
    sec1A,
    sec1B,
    sec2A,
    staffUser,
    presUser,
    saUser,
    targetUser,
    activeStu,
    activeSession: activeSession!,
    studentAdminGrant: studentAdminGrant!,
    presStu,
    c2Stu,
  };
}

describe("Student management DAL (Prompt 8.3)", () => {
  it("createStudent: normalizes rollNo, enforces email domain + rollPattern + uniqueness, creates invited + active enrolment", () =>
    withRollback(async (tx) => {
      const f = await seedFixture(tx);
      const caScope = await scopeFor(adminViewer(f.staffUser.id, f.c1.id), "students", "write", {
        db: tx,
      });

      // Invalid email domain rejected
      await expect(
        createStudent(caScope, tx, {
          rollNo: "mgmt-0099",
          fullName: "Bad Domain",
          officialEmail: "bad@outside.example",
          batchId: f.b1.id,
          sectionId: f.sec1A.id,
        }),
      ).rejects.toBeInstanceOf(RuleViolationError);

      // Campus roll pattern enforced
      await expect(
        createStudent(caScope, tx, {
          rollNo: "WRONG-1",
          fullName: "Wrong Pattern",
          officialEmail: "wrong@students.mirai.test",
          batchId: f.b1.id,
        }),
      ).rejects.toBeInstanceOf(RuleViolationError);

      // Campus admin passing another campusId is rejected (403)
      await expect(
        createStudent(caScope, tx, {
          campusId: f.c2.id,
          rollNo: "MGMT-0099",
          fullName: "Cross Campus",
          officialEmail: "cross@students.mirai.test",
          batchId: f.b2.id,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Valid create normalizes rollNo + email and creates invited status + 1 active enrolment
      const created = await createStudent(caScope, tx, {
        rollNo: "  mgmt-0099  ",
        fullName: "  Asha Verma ",
        officialEmail: "Asha.Verma@STUDENTS.mirai.test ",
        batchId: f.b1.id,
        sectionId: f.sec1A.id,
        phone: "+919800001111",
        track: "Full-stack",
      });
      expect(created.campusId).toBe(f.c1.id);
      expect(created.rollNo).toBe("MGMT-0099");
      expect(created.officialEmail).toBe("asha.verma@students.mirai.test");
      expect(created.status).toBe("invited");
      expect(created.batchId).toBe(f.b1.id);

      const enrolments = await tx
        .select()
        .from(schema.enrolment)
        .where(eq(schema.enrolment.studentId, created.id));
      expect(enrolments).toHaveLength(1);
      expect(enrolments[0]!.isActive).toBe(true);
      expect(enrolments[0]!.reason).toBe("admission");

      // Duplicate roll number yields friendly field error
      await expect(
        createStudent(caScope, tx, {
          rollNo: "MGMT-0099",
          fullName: "Duplicate Roll",
          officialEmail: "dup.roll@students.mirai.test",
          batchId: f.b1.id,
        }),
      ).rejects.toMatchObject({ field: "rollNo", code: "student_duplicate_roll_no" });
    }));

  it("updateStudent: updates roster + closes/replaces active enrolment on batch/section change while keeping single active enrolment", () =>
    withRollback(async (tx) => {
      const f = await seedFixture(tx);
      const staffScope = await scopeFor(adminViewer(f.staffUser.id, f.c1.id), "students", "write", {
        db: tx,
      });

      // Same-batch section change closes previous active enrolment and opens a section_change row
      const res1 = await updateStudent(staffScope, tx, {
        studentId: f.activeStu.id,
        rollNo: "mgmt-0001",
        fullName: "Active One Updated",
        officialEmail: "active.one@students.mirai.test",
        batchId: f.b1.id,
        sectionId: f.sec1B.id,
        track: "AI / ML",
      });
      expect(res1.after.sectionId).toBe(f.sec1B.id);
      expect(res1.after.track).toBe("AI / ML");

      // Batch change creates a repeat row; only 1 active enrolment exists
      await updateStudent(staffScope, tx, {
        studentId: f.activeStu.id,
        rollNo: "mgmt-0001",
        fullName: "Active One Updated",
        officialEmail: "active.one@students.mirai.test",
        batchId: f.b1Alt.id,
        sectionId: null,
        track: "AI / ML",
      });
      const allEnrols = await tx
        .select()
        .from(schema.enrolment)
        .where(eq(schema.enrolment.studentId, f.activeStu.id));
      expect(allEnrols).toHaveLength(3);
      expect(allEnrols.filter((e) => e.isActive)).toHaveLength(1);
      expect(allEnrols.find((e) => e.isActive)?.reason).toBe("repeat");

      // campus_admin_student cannot overwrite phone (existing phone preserved; null returned)
      const presScope = await scopeFor(
        adminViewer(f.presUser.id, f.c1.id, "president"),
        "students",
        "write",
        { db: tx },
      );
      const resPres = await updateStudent(presScope, tx, {
        studentId: f.activeStu.id,
        rollNo: "mgmt-0001",
        fullName: "Pres Edit",
        officialEmail: "active.one@students.mirai.test",
        batchId: f.b1Alt.id,
        phone: "+911111111111",
      });
      expect(resPres.after.phone).toBeNull();
      const [dbRow] = await tx
        .select({ phone: schema.student.phone })
        .from(schema.student)
        .where(eq(schema.student.id, f.activeStu.id));
      expect(dbRow?.phone).toBe("+919876543210");

      // Cross-campus target returns NotFoundError (404)
      await expect(
        updateStudent(staffScope, tx, {
          studentId: f.c2Stu.id,
          rollNo: "C2-001",
          fullName: "Nope",
          officialEmail: "c2.stu@students.mirai.test",
          batchId: f.b1.id,
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    }));

  it("deactivateStudent & reactivateStudent: revokes sessions/user, handles admin grant flag & HQ revocation", () =>
    withRollback(async (tx) => {
      const f = await seedFixture(tx);
      const caScope = await scopeFor(adminViewer(f.staffUser.id, f.c1.id), "students", "write", {
        db: tx,
      });

      // Campus admin deactivating student with admin grant cannot revoke grant directly
      await expect(
        deactivateStudent(caScope, tx, {
          studentId: f.activeStu.id,
          actorUserId: f.staffUser.id,
          reason: "Suspended",
          revokeAdminGrant: true,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Campus admin deactivating suspends user/sessions and flags active grant
      const deact = await deactivateStudent(caScope, tx, {
        studentId: f.activeStu.id,
        actorUserId: f.staffUser.id,
        reason: "Term break",
      });
      expect(deact.after.status).toBe("inactive");
      expect(deact.hasActiveAdminGrant).toBe(true);
      expect(deact.revokedGrant).toBeNull();
      expect(deact.sessionsRevoked).toBeGreaterThanOrEqual(1);

      const [uAfter] = await tx
        .select({ status: schema.user.status })
        .from(schema.user)
        .where(eq(schema.user.id, f.targetUser.id));
      expect(uAfter?.status).toBe("disabled");

      const remainingSessions = await tx
        .select()
        .from(schema.session)
        .where(eq(schema.session.id, f.activeSession.id));
      expect(remainingSessions).toHaveLength(0);

      // Reactivate restores active status and user account
      const react = await reactivateStudent(caScope, tx, {
        studentId: f.activeStu.id,
        reason: "Returned to campus",
      });
      expect(react.after.status).toBe("active");
      const [uRestored] = await tx
        .select({ status: schema.user.status })
        .from(schema.user)
        .where(eq(schema.user.id, f.targetUser.id));
      expect(uRestored?.status).toBe("active");

      // HQ deactivation with revokeAdminGrant requires fresh auth, then revokes grant cleanly
      const staleHqScope = await scopeFor(
        superAdminViewer(f.saUser.id, false),
        "students",
        "write",
        {
          db: tx,
        },
      );
      await expect(
        deactivateStudent(staleHqScope, tx, {
          studentId: f.activeStu.id,
          actorUserId: f.saUser.id,
          reason: "Expelled",
          revokeAdminGrant: true,
          hasFreshAuth: false,
        }),
      ).rejects.toBeInstanceOf(FreshAuthRequiredError);

      const hqScope = await scopeFor(superAdminViewer(f.saUser.id, true), "students", "write", {
        db: tx,
      });
      const hqDeact = await deactivateStudent(hqScope, tx, {
        studentId: f.activeStu.id,
        actorUserId: f.saUser.id,
        reason: "Graduated early / leave",
        revokeAdminGrant: true,
        hasFreshAuth: true,
      });
      expect(hqDeact.hasActiveAdminGrant).toBe(false);
      expect(hqDeact.revokedGrant?.before.grantId).toBe(f.studentAdminGrant.id);

      const [revokedRow] = await tx
        .select({ revokedAt: schema.roleAssignment.revokedAt })
        .from(schema.roleAssignment)
        .where(eq(schema.roleAssignment.id, f.studentAdminGrant.id));
      expect(revokedRow?.revokedAt).not.toBeNull();
    }));

  it("resendStudentActivation: issues hashed token, mails link, enforces invited-only & rate limit", () =>
    withRollback(async (tx) => {
      const f = await seedFixture(tx);
      const caScope = await scopeFor(adminViewer(f.staffUser.id, f.c1.id), "students", "write", {
        db: tx,
      });

      const created = await createStudent(caScope, tx, {
        rollNo: "MGMT-0105",
        fullName: "Invite Target",
        officialEmail: "invite.target@students.mirai.test",
        batchId: f.b1.id,
      });

      // Already-active student cannot be resent activation
      await expect(
        resendStudentActivation(caScope, tx, { studentId: f.activeStu.id }),
      ).rejects.toBeInstanceOf(RuleViolationError);

      const sent: SendMailInput[] = [];
      const mockMailer: Mailer = {
        defaultFrom: "noreply@mirai.test",
        sendMail(input) {
          sent.push(input);
          return Promise.resolve({ messageId: "msg-1", accepted: [input.to], rejected: [] });
        },
      };

      const res = await resendStudentActivation(caScope, tx, {
        studentId: created.id,
        mailer: mockMailer,
        baseURL: "http://localhost:3000",
      });
      expect(res.email).toBe("invite.target@students.mirai.test");
      expect(sent).toHaveLength(1);
      expect(sent[0]!.text).toContain("/activate/verify?token=");

      const tokens = await tx
        .select()
        .from(schema.activationToken)
        .where(eq(schema.activationToken.studentId, created.id));
      expect(tokens).toHaveLength(1);
      expect(tokens[0]!.purpose).toBe("student_activation");

      // Mail failure deletes no-hang / surfaces friendly RuleViolationError
      const failingMailer: Mailer = {
        defaultFrom: "noreply@mirai.test",
        sendMail() {
          return Promise.reject(new MailDeliveryError("SMTP down"));
        },
      };
      await expect(
        resendStudentActivation(caScope, tx, {
          studentId: created.id,
          mailer: failingMailer,
        }),
      ).rejects.toMatchObject({ code: "activation_mail_failed" });

      // Default per-email rate limit is 5/hr; after 5 calls (including above), the 6th is rate-limited
      const now = new Date();
      await resendStudentActivation(caScope, tx, {
        studentId: created.id,
        mailer: mockMailer,
        now,
      });
      await resendStudentActivation(caScope, tx, {
        studentId: created.id,
        mailer: mockMailer,
        now,
      });
      await resendStudentActivation(caScope, tx, {
        studentId: created.id,
        mailer: mockMailer,
        now,
      });
      await expect(
        resendStudentActivation(caScope, tx, { studentId: created.id, mailer: mockMailer, now }),
      ).rejects.toMatchObject({ code: "activation_rate_limited" });
    }));

  it("transferStudent: HQ-only, closes prior enrolment, opens single active enrolment at target, revokes old grant with confirmation", () =>
    withRollback(async (tx) => {
      const f = await seedFixture(tx);
      const caScope = await scopeFor(adminViewer(f.staffUser.id, f.c1.id), "students", "write", {
        db: tx,
      });
      const hqScope = await scopeFor(superAdminViewer(f.saUser.id, true), "students", "write", {
        db: tx,
      });

      // Campus Admin cannot transfer (403)
      await expect(
        transferStudent(caScope, tx, {
          studentId: f.activeStu.id,
          actorUserId: f.staffUser.id,
          targetCampusId: f.c2.id,
          targetBatchId: f.b2.id,
          reason: "Unauthorized transfer",
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Transfer with active campus_admin grant requires explicit confirmation
      await expect(
        transferStudent(hqScope, tx, {
          studentId: f.activeStu.id,
          actorUserId: f.saUser.id,
          targetCampusId: f.c2.id,
          targetBatchId: f.b2.id,
          targetSectionId: f.sec2A.id,
          rollNo: "C2-TRN-01",
          reason: "Relocation",
          confirmRevokeGrant: false,
          hasFreshAuth: true,
        }),
      ).rejects.toMatchObject({
        field: "confirmRevokeGrant",
        code: "transfer_grant_confirmation_required",
      });

      // Confirmed transfer moves campus, ends prior enrolment, creates single active 'transfer' row, revokes old grant
      const transferred = await transferStudent(hqScope, tx, {
        studentId: f.activeStu.id,
        actorUserId: f.saUser.id,
        targetCampusId: f.c2.id,
        targetBatchId: f.b2.id,
        targetSectionId: f.sec2A.id,
        rollNo: "c2-trn-01",
        reason: "Relocation to Campus 2",
        confirmRevokeGrant: true,
        hasFreshAuth: true,
      });

      expect(transferred.before.campusId).toBe(f.c1.id);
      expect(transferred.after.campusId).toBe(f.c2.id);
      expect(transferred.after.rollNo).toBe("C2-TRN-01");
      expect(transferred.revokedGrant?.before.grantId).toBe(f.studentAdminGrant.id);

      const enrols = await tx
        .select()
        .from(schema.enrolment)
        .where(eq(schema.enrolment.studentId, f.activeStu.id));
      expect(enrols).toHaveLength(2);
      const activeEnrols = enrols.filter((e) => e.isActive);
      const closedEnrols = enrols.filter((e) => !e.isActive);
      expect(activeEnrols).toHaveLength(1);
      expect(activeEnrols[0]!.batchId).toBe(f.b2.id);
      expect(activeEnrols[0]!.reason).toBe("transfer");
      expect(closedEnrols).toHaveLength(1);
      expect(closedEnrols[0]!.endsOn).not.toBeNull();

      // Old-campus admin no longer sees transferred student (404)
      const caReadScope = await scopeFor(adminViewer(f.staffUser.id, f.c1.id), "students", "read", {
        db: tx,
      });
      await expect(getStudentDetail(caReadScope, f.activeStu.id, tx)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(listStudentActivity(caReadScope, f.activeStu.id, tx)).rejects.toBeInstanceOf(
        NotFoundError,
      );

      // Old-campus audit rows are hidden even if a campus admin on the new campus inspects activity
      await tx.insert(schema.auditLog).values({
        actorUserId: f.staffUser.id,
        actorRoles: ["campus_admin"],
        action: "student.update",
        entityType: "student",
        entityId: f.activeStu.id,
        campusId: f.c1.id,
        before: { phone: "+919876543210" },
        after: { phone: "+919876543210" },
      });
      await tx.insert(schema.auditLog).values({
        actorUserId: f.saUser.id,
        actorRoles: ["super_admin"],
        action: "student.transfer",
        entityType: "student",
        entityId: f.activeStu.id,
        campusId: f.c2.id,
        before: { campusId: f.c1.id },
        after: { campusId: f.c2.id, phone: "+919876543210", deactivationReason: "hidden" },
      });

      const presC2 = await makeUser(tx, {
        name: "Pres C2",
        email: "presc2@students.mirai.test",
        status: "active",
      });
      const presC2Scope = await scopeFor(
        adminViewer(presC2.id, f.c2.id, "president"),
        "students",
        "read",
        { db: tx },
      );
      const activityForPresC2 = await listStudentActivity(presC2Scope, f.activeStu.id, tx);
      expect(activityForPresC2).toHaveLength(1);
      expect(activityForPresC2[0]!.action).toBe("student.transfer");
      expect(activityForPresC2[0]!.after).not.toHaveProperty("phone");
      expect(activityForPresC2[0]!.after).not.toHaveProperty("deactivationReason");
    }));
});
