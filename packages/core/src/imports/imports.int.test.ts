import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import {
  makeBatch,
  makeCampus,
  makeSection,
  makeSession,
  makeStudent,
  makeUser,
} from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import {
  ForbiddenError,
  NotFoundError,
  scopeFor,
  type AuthenticatedViewer,
  type Scope,
} from "../authz";
import { RuleViolationError } from "../dal/rules";
import { consume, hashRateLimitKey } from "../ratelimit";
import {
  buildImportReportCsv,
  CLEAR_TOKEN,
  confirmImportJob,
  getImportJob,
  IMPORT_ACTIVATION_RUNS_PER_HOUR,
  ImportFileRejectionError,
  listImportJobRows,
  listRecentImportJobs,
  runDryRunImport,
  sendImportActivationEmails,
  STUDENT_IMPORT_CONTRACT,
  type StudentCreatePayload,
  type StudentUpdatePayload,
} from "./index";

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

function superAdminViewer(userId: string): AuthenticatedViewer {
  return {
    authenticated: true,
    userId,
    email: "sa@staff.mirai.test",
    name: "HQ",
    emailVerified: true,
    twoFactorEnabled: true,
    session: { id: "s2", createdAt: new Date(), lastActiveAt: new Date(), reauthAt: new Date() },
    grants: [{ id: "g2", role: "super_admin", campusId: null, title: null }],
  };
}

async function seedImportWorld(tx: Executor) {
  const campusA = await makeCampus(tx, {
    slug: "imp-a",
    name: "Import Campus A",
    settings: { rollNoPattern: "^IMP-[0-9]{3}$" },
  });
  const campusB = await makeCampus(tx, {
    slug: "imp-b",
    name: "Import Campus B",
  });

  await tx
    .update(schema.academicSession)
    .set({ isCurrent: false })
    .where(eq(schema.academicSession.isCurrent, true));
  const session = await makeSession(tx, { label: "2026-27-imp", isCurrent: true });

  const batchY1 = await makeBatch(tx, campusA.id, {
    startYear: 2026,
    endYear: 2030,
    label: "2026–2030",
  });
  const batchY2 = await makeBatch(tx, campusA.id, {
    startYear: 2025,
    endYear: 2029,
    label: "2025–2029",
  });
  await tx.insert(schema.batchSessionYear).values([
    { batchId: batchY1.id, sessionId: session.id, yearOfStudy: 1 },
    { batchId: batchY2.id, sessionId: session.id, yearOfStudy: 2 },
  ]);

  const secY1A = await makeSection(tx, batchY1.id, "A");
  const secY1B = await makeSection(tx, batchY1.id, "B");
  const secY2A = await makeSection(tx, batchY2.id, "A");

  await tx
    .insert(schema.allowedEmailDomain)
    .values({ domain: "students.mirai.test", kind: "student", active: true })
    .onConflictDoNothing();

  // Existing student 1 (will be updated with empty cells preserved)
  const s1 = await makeStudent(tx, campusA.id, {
    rollNo: "IMP-001",
    fullName: "Existing One",
    officialEmail: "imp001@students.mirai.test",
    phone: "+919876543210",
    status: "active",
  });
  await tx.insert(schema.studentProfile).values({
    studentId: s1.id,
    track: "Backend",
  });
  await tx.insert(schema.enrolment).values({
    studentId: s1.id,
    batchId: batchY1.id,
    sectionId: secY1A.id,
    startsOn: "2026-07-01",
    isActive: true,
    reason: "admission",
  });

  // Existing student 2 (will have section, phone, track cleared via __CLEAR__)
  const s2 = await makeStudent(tx, campusA.id, {
    rollNo: "IMP-002",
    fullName: "Existing Two",
    officialEmail: "imp002@students.mirai.test",
    phone: "+919811111111",
    status: "invited",
  });
  await tx.insert(schema.studentProfile).values({
    studentId: s2.id,
    track: "Systems",
  });
  await tx.insert(schema.enrolment).values({
    studentId: s2.id,
    batchId: batchY1.id,
    sectionId: secY1B.id,
    startsOn: "2026-07-01",
    isActive: true,
    reason: "admission",
  });

  // Existing student 3 (unchanged)
  const s3 = await makeStudent(tx, campusA.id, {
    rollNo: "IMP-003",
    fullName: "Existing Three",
    officialEmail: "imp003@students.mirai.test",
    phone: "+919822222222",
    status: "active",
  });
  await tx.insert(schema.studentProfile).values({
    studentId: s3.id,
    track: "Data",
  });
  await tx.insert(schema.enrolment).values({
    studentId: s3.id,
    batchId: batchY2.id,
    sectionId: secY2A.id,
    startsOn: "2026-07-01",
    isActive: true,
    reason: "admission",
  });

  // Other campus student (for AC-IMP-02 cross-campus roll_no rejection)
  const foreignStudent = await makeStudent(tx, campusB.id, {
    rollNo: "IMP-999",
    fullName: "Foreign Student",
    officialEmail: "foreign999@students.mirai.test",
    status: "active",
  });

  const staffUser = await makeUser(tx, {
    name: "Staff CA",
    email: "staff.imp@staff.mirai.test",
    status: "active",
  });
  const presUser = await makeUser(tx, {
    name: "Pres CA",
    email: "pres.imp@staff.mirai.test",
    status: "active",
  });
  const saUser = await makeUser(tx, {
    name: "HQ SA",
    email: "sa.imp@staff.mirai.test",
    status: "active",
    twoFactorEnabled: true,
  });

  return {
    campusA,
    campusB,
    batchY1,
    batchY2,
    secY1A,
    secY1B,
    secY2A,
    s1,
    s2,
    s3,
    foreignStudent,
    staffUser,
    presUser,
    saUser,
  };
}

describe("Student import dry-run pipeline (Prompt 9.2: AC-IMP-01 & AC-IMP-02)", () => {
  it("AC-IMP-01 & AC-IMP-02: processes fixture CSV covering create, empty vs __CLEAR__, unchanged, cross-campus, duplicates, domain, batch/section, pattern, and writes nothing to student or enrolment", () =>
    withRollback(async (tx: Executor) => {
      const f = await seedImportWorld(tx);
      const scope = await scopeFor(adminViewer(f.staffUser.id, f.campusA.id), "imports", "write", {
        db: tx,
      });

      // Same roll number on both campuses (allowed by student_campus_roll_no_key).
      const shared = await makeStudent(tx, f.campusA.id, {
        rollNo: "IMP-998",
        fullName: "Shared Roll A",
        officialEmail: "shared998a@students.mirai.test",
        status: "active",
      });
      await tx.insert(schema.enrolment).values({
        studentId: shared.id,
        batchId: f.batchY1.id,
        startsOn: "2026-07-01",
        isActive: true,
        reason: "admission",
      });
      await makeStudent(tx, f.campusB.id, {
        rollNo: "IMP-998",
        fullName: "Shared Roll B",
        officialEmail: "shared998b@students.mirai.test",
        status: "active",
      });

      const [studentsBeforeRow] = await tx
        .select({ cnt: sql<number>`count(*)::int` })
        .from(schema.student);
      const [enrolmentsBeforeRow] = await tx
        .select({ cnt: sql<number>`count(*)::int` })
        .from(schema.enrolment);
      const studentsBefore = studentsBeforeRow?.cnt ?? 0;
      const enrolmentsBefore = enrolmentsBeforeRow?.cnt ?? 0;

      const fixtureCsv = [
        "\uFEFFroll_no,name,email,year,section,phone,track",
        // Row 1: valid create (year 1 -> batchY1, section b -> B, 10-digit Indian mobile -> +91...)
        "imp-101,New Student 101,new101@students.mirai.test,1,b,9876543210,Full-stack",
        // Row 2: valid update with empty cells (email, year, phone, track empty -> NO CHANGE)
        "IMP-001,Updated One,,,b,,",
        // Row 3: valid update with __CLEAR__ on section, phone, track
        `IMP-002,,${""},,${CLEAR_TOKEN},${CLEAR_TOKEN},${CLEAR_TOKEN}`,
        // Row 4: unchanged (exact same values, 10-digit mobile matches stored +919822222222)
        "IMP-003,Existing Three,imp003@students.mirai.test,2,A,9822222222,Data",
        // Row 5: cross-campus roll_no (IMP-999 belongs to Import Campus B) -> reject
        "imp-999,Cross Campus,cross@students.mirai.test,1,A,,",
        // Row 6: duplicate roll_no in file (IMP-110 again on Row 14) -> both rows rejected
        "IMP-110,Dup Roll A,dup110a@students.mirai.test,1,A,,",
        // Row 7: duplicate email in file (dupmail@ again on Row 15) -> both rows rejected
        "IMP-111,Dup Email A,dupmail@students.mirai.test,1,A,,",
        // Row 8: disallowed email domain -> reject
        "IMP-103,Bad Domain,bad@outside.example,1,A,,",
        // Row 9: missing required fields for new student (no email, no year) -> reject
        "IMP-104,Missing Fields,,,,,",
        // Row 10: unmapped year (year 4 has no batch_session_year) -> reject
        "IMP-105,Bad Year,new105@students.mirai.test,4,A,,",
        // Row 11: missing section in resolved batch (year 2 has only section A, not Z) -> reject
        "IMP-106,Bad Section,new106@students.mirai.test,2,Z,,",
        // Row 12: roll_no pattern mismatch -> reject
        "BAD-ROLL,Bad Pattern,badroll@students.mirai.test,1,A,,",
        // Row 13: email already taken in DB by IMP-001 -> reject
        "IMP-107,Taken Email,imp001@students.mirai.test,1,A,,",
        // Row 14: second copy of roll_no IMP-110 (normalised from lower case)
        "imp-110,Dup Roll B,dup110b@students.mirai.test,1,A,,",
        // Row 15: second copy of email dupmail@
        "IMP-112,Dup Email B,dupmail@students.mirai.test,1,A,,",
        // Row 16: IMP-998 exists on BOTH campuses: the importing campus's record is the match -> update
        "IMP-998,Shared Roll Updated,,,,,",
      ].join("\r\n");

      const now = new Date("2026-11-27T11:00:00.000Z");
      const result = await runDryRunImport(
        scope,
        STUDENT_IMPORT_CONTRACT,
        {
          fileName: "C:\\fakepath\\cohort-2026.csv",
          bytes: new TextEncoder().encode(fixtureCsv),
          actorUserId: f.staffUser.id,
          now,
        },
        tx,
      );

      // AC-IMP-01: student & enrolment tables completely untouched
      const [studentsAfterRow] = await tx
        .select({ cnt: sql<number>`count(*)::int` })
        .from(schema.student);
      const [enrolmentsAfterRow] = await tx
        .select({ cnt: sql<number>`count(*)::int` })
        .from(schema.enrolment);
      expect(studentsAfterRow?.cnt ?? 0).toBe(studentsBefore);
      expect(enrolmentsAfterRow?.cnt ?? 0).toBe(enrolmentsBefore);

      // Existing student rows unchanged in DB
      const [s1Db] = await tx.select().from(schema.student).where(eq(schema.student.id, f.s1.id));
      expect(s1Db?.fullName).toBe("Existing One");
      expect(s1Db?.phone).toBe("+919876543210");

      const [s2Db] = await tx.select().from(schema.student).where(eq(schema.student.id, f.s2.id));
      expect(s2Db?.phone).toBe("+919811111111");

      // Job metadata & 30-day retention timestamp
      expect(result.job.kind).toBe("students");
      expect(result.job.status).toBe("validated");
      expect(result.job.fileName).toBe("cohort-2026.csv");
      expect(result.job.fileSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(result.job.retainUntil.getTime() - now.getTime()).toBe(30 * 24 * 60 * 60 * 1000);
      expect(result.job.expiresAt.getTime() - now.getTime()).toBe(24 * 60 * 60 * 1000);
      expect(result.summary).toEqual({
        totalRows: 16,
        createCount: 1,
        updateCount: 3,
        unchangedCount: 1,
        rejectCount: 11,
        headers: ["roll_no", "name", "email", "year", "section", "phone", "track"],
      });

      const byRow = new Map(result.rows.map((r) => [r.rowNo, r]));

      // Row 1: create
      const r1 = byRow.get(1)!;
      expect(r1.action).toBe("create");
      expect(r1.targetStudentId).toBeNull();
      expect(r1.parsed as StudentCreatePayload).toMatchObject({
        kind: "create",
        rollNo: "IMP-101",
        fullName: "New Student 101",
        officialEmail: "new101@students.mirai.test",
        batchId: f.batchY1.id,
        sectionId: f.secY1B.id,
        phone: "+919876543210",
        track: "Full-stack",
      });

      // Row 2: update with empty cells preserved (only name + section in diff)
      const r2 = byRow.get(2)!;
      expect(r2.action).toBe("update");
      expect(r2.targetStudentId).toBe(f.s1.id);
      expect(r2.diff.map((d) => d.field)).toEqual(["name", "section"]);
      const r2Parsed = r2.parsed as StudentUpdatePayload;
      expect(r2Parsed.fullName).toBe("Updated One");
      expect(r2Parsed.sectionId).toBe(f.secY1B.id);
      expect(r2Parsed.officialEmail).toBeUndefined();
      expect(r2Parsed.phone).toBeUndefined();
      expect(r2Parsed.track).toBeUndefined();

      // Row 3: update with __CLEAR__
      const r3 = byRow.get(3)!;
      expect(r3.action).toBe("update");
      expect(r3.targetStudentId).toBe(f.s2.id);
      expect(r3.diff).toEqual([
        { field: "section", label: "Section", kind: "clear", before: "B", after: null },
        { field: "phone", label: "Phone", kind: "clear", before: "+919811111111", after: null },
        { field: "track", label: "Track", kind: "clear", before: "Systems", after: null },
      ]);
      expect(r3.parsed as StudentUpdatePayload).toMatchObject({
        kind: "update",
        studentId: f.s2.id,
        sectionId: null,
        phone: null,
        track: null,
      });

      // Row 4: unchanged
      expect(byRow.get(4)!.action).toBe("unchanged");
      expect(byRow.get(4)!.diff).toEqual([]);

      // Row 5: cross-campus rejection
      expect(byRow.get(5)!.action).toBe("reject");
      expect(byRow.get(5)!.errors[0]).toMatchObject({
        field: "roll_no",
        code: "cross_campus_roll_no",
      });
      expect(byRow.get(5)!.errors[0]!.message).toContain("Import Campus B");

      // Rows 6 + 14 and 7 + 15: in-file duplicates reject EVERY copy, naming all rows
      for (const rowNo of [6, 14]) {
        const dup = byRow.get(rowNo)!;
        expect(dup.action).toBe("reject");
        const err = dup.errors.find((e) => e.code === "duplicate_roll_no_in_file");
        expect(err?.message).toContain("rows 6, 14");
      }
      for (const rowNo of [7, 15]) {
        const dup = byRow.get(rowNo)!;
        expect(dup.action).toBe("reject");
        const err = dup.errors.find((e) => e.code === "duplicate_email_in_file");
        expect(err?.message).toContain("rows 7, 15");
      }

      // Row 16: own-campus match wins over the same roll number on another campus
      const r16 = byRow.get(16)!;
      expect(r16.action).toBe("update");
      expect(r16.targetStudentId).toBe(shared.id);
      expect(r16.diff.map((d) => d.field)).toEqual(["name"]);

      // Row 8: disallowed email domain
      expect(byRow.get(8)!.action).toBe("reject");
      expect(byRow.get(8)!.errors.some((e) => e.code === "disallowed_email_domain")).toBe(true);

      // Row 9: missing required fields for new student
      expect(byRow.get(9)!.action).toBe("reject");
      expect(byRow.get(9)!.errors.map((e) => e.field)).toEqual(
        expect.arrayContaining(["email", "year"]),
      );

      // Row 10: unmapped year
      expect(byRow.get(10)!.action).toBe("reject");
      expect(byRow.get(10)!.errors.some((e) => e.code === "batch_year_not_found")).toBe(true);

      // Row 11: missing section in resolved batch
      expect(byRow.get(11)!.action).toBe("reject");
      expect(byRow.get(11)!.errors.some((e) => e.code === "section_not_found")).toBe(true);
      // Actionable: the message lists the sections that do exist (9.4 A7).
      expect(byRow.get(11)!.errors.find((e) => e.code === "section_not_found")?.message).toContain(
        "Use one of: A, or leave section empty.",
      );
      expect(
        byRow.get(10)!.errors.find((e) => e.code === "batch_year_not_found")?.message,
      ).toContain("ask Mirai HQ to map a batch");

      // Row 12: rollNoPattern mismatch
      expect(byRow.get(12)!.action).toBe("reject");
      expect(byRow.get(12)!.errors.some((e) => e.code === "student_roll_pattern")).toBe(true);

      // Row 13: DB duplicate email
      expect(byRow.get(13)!.action).toBe("reject");
      expect(byRow.get(13)!.errors.some((e) => e.code === "duplicate_email")).toBe(true);
    }));

  it("enforces campus scope, refuses the phone column for campus_admin_student, and supports HQ target campus", () =>
    withRollback(async (tx: Executor) => {
      const f = await seedImportWorld(tx);

      // Campus admin cannot target another campus
      const staffScope = await scopeFor(
        adminViewer(f.staffUser.id, f.campusA.id),
        "imports",
        "write",
        { db: tx },
      );
      await expect(
        runDryRunImport(
          staffScope,
          STUDENT_IMPORT_CONTRACT,
          {
            fileName: "tamper.csv",
            bytes: "roll_no,name,email,year\nIMP-200,X,x@students.mirai.test,1\n",
            campusId: f.campusB.id,
            actorUserId: f.staffUser.id,
          },
          tx,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // President (campus_admin_student) may not use the phone column: whole-file rejection
      // (plan.md §14.1.1 step 2), before any row is processed and with no job written.
      const presScope = await scopeFor(
        adminViewer(f.presUser.id, f.campusA.id, "president"),
        "imports",
        "write",
        { db: tx },
      );
      const jobsBefore = await tx.select({ id: schema.importJob.id }).from(schema.importJob);
      const phoneAttempt = runDryRunImport(
        presScope,
        STUDENT_IMPORT_CONTRACT,
        {
          fileName: "pres.csv",
          bytes: `roll_no,phone,track\nIMP-001,${CLEAR_TOKEN},Systems\n`,
          actorUserId: f.presUser.id,
        },
        tx,
      );
      await expect(phoneAttempt).rejects.toBeInstanceOf(ImportFileRejectionError);
      await expect(phoneAttempt).rejects.toMatchObject({ code: "column_not_permitted" });
      const jobsAfter = await tx.select({ id: schema.importJob.id }).from(schema.importJob);
      expect(jobsAfter).toHaveLength(jobsBefore.length);

      // Without the phone column the President's import works normally.
      const presRes = await runDryRunImport(
        presScope,
        STUDENT_IMPORT_CONTRACT,
        {
          fileName: "pres.csv",
          bytes: `roll_no,track\nIMP-001,Systems\n`,
          actorUserId: f.presUser.id,
        },
        tx,
      );
      expect(presRes.rows[0]!.diff).toEqual([
        { field: "track", label: "Track", kind: "change", before: "Backend", after: "Systems" },
      ]);

      // HQ Super Admin can import into an explicit campusId (and must specify one)
      const saScope = await scopeFor(superAdminViewer(f.saUser.id), "imports", "write", {
        db: tx,
      });
      await expect(
        runDryRunImport(
          saScope,
          STUDENT_IMPORT_CONTRACT,
          {
            fileName: "hq-missing-campus.csv",
            bytes: "roll_no,name,email,year\nIMP-201,Y,y@students.mirai.test,1\n",
            actorUserId: f.saUser.id,
          },
          tx,
        ),
      ).rejects.toThrow(/campus/i);

      const saRes = await runDryRunImport(
        saScope,
        STUDENT_IMPORT_CONTRACT,
        {
          fileName: "hq.csv",
          bytes: "roll_no,name,email,year\nIMP-201,HQ New,hq201@students.mirai.test,1\n",
          campusId: f.campusA.id,
          actorUserId: f.saUser.id,
        },
        tx,
      );
      expect(saRes.job.campusId).toBe(f.campusA.id);
      expect(saRes.summary.createCount).toBe(1);
    }));
});

/** A small file: 2 creates (rows 1, 2), 1 update clearing IMP-002's section (row 3), 1 reject (row 4). */
const CONFIRM_CSV = [
  "roll_no,name,email,year,section,track",
  "IMP-301,DEMO Confirm One,c301@students.mirai.test,1,A,Backend",
  "IMP-302,DEMO Confirm Two,c302@students.mirai.test,2,A,",
  `IMP-002,,,,${CLEAR_TOKEN},`,
  "IMP-303,DEMO Bad Domain,c303@outside.example,1,A,",
].join("\n");

async function dryRun(tx: Executor, scope: Scope, actorUserId: string, now: Date) {
  return runDryRunImport(
    scope,
    STUDENT_IMPORT_CONTRACT,
    { fileName: "confirm.csv", bytes: CONFIRM_CSV, actorUserId, now },
    tx,
  );
}

async function studentByRoll(tx: Executor, campusId: string, rollNo: string) {
  const [row] = await tx
    .select()
    .from(schema.student)
    .where(and(eq(schema.student.campusId, campusId), eq(schema.student.rollNo, rollNo)));
  return row ?? null;
}

describe("Student import confirm, apply, expiry and activation emails (Prompt 9.3)", () => {
  const T0 = new Date("2026-11-27T11:00:00.000Z");

  it("applies creates and updates in one go, records created ids and marks the job applied", () =>
    withRollback(async (tx: Executor) => {
      const f = await seedImportWorld(tx);
      const scope = await scopeFor(adminViewer(f.staffUser.id, f.campusA.id), "imports", "write", {
        db: tx,
      });
      const preview = await dryRun(tx, scope, f.staffUser.id, T0);
      expect(preview.summary).toMatchObject({ createCount: 2, updateCount: 1, rejectCount: 1 });

      const result = await confirmImportJob(
        scope,
        STUDENT_IMPORT_CONTRACT,
        {
          jobId: preview.job.id,
          actorUserId: f.staffUser.id,
          now: new Date(T0.getTime() + 60_000),
        },
        tx,
      );
      expect(result).toMatchObject({ outcome: "applied", appliedRows: 3, createdCount: 2 });

      const one = await studentByRoll(tx, f.campusA.id, "IMP-301");
      expect(one).toMatchObject({ fullName: "DEMO Confirm One", status: "invited" });
      const [enrol] = await tx
        .select()
        .from(schema.enrolment)
        .where(and(eq(schema.enrolment.studentId, one!.id), eq(schema.enrolment.isActive, true)));
      expect(enrol).toMatchObject({ batchId: f.batchY1.id, sectionId: f.secY1A.id });
      expect(await studentByRoll(tx, f.campusA.id, "IMP-303")).toBeNull();

      // IMP-002: section cleared, phone and track untouched (empty cells mean no change).
      const [s2Enrol] = await tx
        .select()
        .from(schema.enrolment)
        .where(and(eq(schema.enrolment.studentId, f.s2.id), eq(schema.enrolment.isActive, true)));
      expect(s2Enrol?.sectionId).toBeNull();
      const s2 = await studentByRoll(tx, f.campusA.id, "IMP-002");
      expect(s2?.phone).toBe("+919811111111");

      const job = await getImportJob(scope, preview.job.id, tx);
      expect(job).toMatchObject({
        status: "applied",
        failureReason: null,
        pendingActivationCount: 2,
      });
      const rows = await listImportJobRows(scope, preview.job.id, { action: "create" }, tx);
      expect(rows.rows.map((r) => r.targetStudentId)).toEqual([
        one!.id,
        (await studentByRoll(tx, f.campusA.id, "IMP-302"))!.id,
      ]);

      // A second confirm is refused.
      await expect(
        confirmImportJob(
          scope,
          STUDENT_IMPORT_CONTRACT,
          { jobId: preview.job.id, actorUserId: f.staffUser.id },
          tx,
        ),
      ).rejects.toBeInstanceOf(RuleViolationError);
    }));

  it("a forced mid-apply failure rolls back every row and marks the job failed with the reason", () =>
    withRollback(async (tx: Executor) => {
      const f = await seedImportWorld(tx);
      const scope = await scopeFor(adminViewer(f.staffUser.id, f.campusA.id), "imports", "write", {
        db: tx,
      });
      const preview = await dryRun(tx, scope, f.staffUser.id, T0);
      const [enrolmentsBefore] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.enrolment);

      const applied: number[] = [];
      const result = await confirmImportJob(
        scope,
        STUDENT_IMPORT_CONTRACT,
        {
          jobId: preview.job.id,
          actorUserId: f.staffUser.id,
          now: T0,
          hooks: {
            afterRow: (rowNo) => {
              applied.push(rowNo);
              if (rowNo === 2) throw new Error("forced failure after row 2");
            },
          },
        },
        tx,
      );

      expect(applied).toEqual([1, 2]);
      expect(result.outcome).toBe("failed");
      expect(result.failureReason).toContain("row 2");
      expect(result.failureReason).toContain("nothing was changed");
      // Rows 1 and 2 had been written inside the savepoint: both are gone, and row 3 never ran.
      expect(await studentByRoll(tx, f.campusA.id, "IMP-301")).toBeNull();
      expect(await studentByRoll(tx, f.campusA.id, "IMP-302")).toBeNull();
      const [enrolmentsAfter] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.enrolment);
      expect(enrolmentsAfter?.n).toBe(enrolmentsBefore?.n);
      const [s2Enrol] = await tx
        .select()
        .from(schema.enrolment)
        .where(and(eq(schema.enrolment.studentId, f.s2.id), eq(schema.enrolment.isActive, true)));
      expect(s2Enrol?.sectionId).toBe(f.secY1B.id);

      const job = await getImportJob(scope, preview.job.id, tx);
      expect(job.status).toBe("failed");
      expect(job.failureReason).toBe(result.failureReason);
      const rows = await listImportJobRows(scope, preview.job.id, { action: "create" }, tx);
      expect(rows.rows.every((r) => r.targetStudentId === null)).toBe(true);
    }));

  it("an expired job (past 24 h) cannot be confirmed and is marked expired", () =>
    withRollback(async (tx: Executor) => {
      const f = await seedImportWorld(tx);
      const scope = await scopeFor(adminViewer(f.staffUser.id, f.campusA.id), "imports", "write", {
        db: tx,
      });
      const preview = await dryRun(tx, scope, f.staffUser.id, T0);
      const late = new Date(T0.getTime() + 24 * 60 * 60 * 1000 + 1000);
      const result = await confirmImportJob(
        scope,
        STUDENT_IMPORT_CONTRACT,
        { jobId: preview.job.id, actorUserId: f.staffUser.id, now: late },
        tx,
      );
      expect(result.outcome).toBe("expired");
      expect(result.failureReason).toContain("24-hour");
      expect(await studentByRoll(tx, f.campusA.id, "IMP-301")).toBeNull();
      expect((await getImportJob(scope, preview.job.id, tx)).status).toBe("expired");
      await expect(
        confirmImportJob(
          scope,
          STUDENT_IMPORT_CONTRACT,
          { jobId: preview.job.id, actorUserId: f.staffUser.id, now: late },
          tx,
        ),
      ).rejects.toThrow(/already expired/);
    }));

  it("fails without applying when the roster changed since the preview", () =>
    withRollback(async (tx: Executor) => {
      const f = await seedImportWorld(tx);
      const scope = await scopeFor(adminViewer(f.staffUser.id, f.campusA.id), "imports", "write", {
        db: tx,
      });
      const preview = await dryRun(tx, scope, f.staffUser.id, T0);
      // Someone adds a student with row 1's email after the preview.
      await makeStudent(tx, f.campusA.id, {
        rollNo: "IMP-399",
        fullName: "DEMO Late Arrival",
        officialEmail: "c301@students.mirai.test",
        status: "invited",
      });
      const result = await confirmImportJob(
        scope,
        STUDENT_IMPORT_CONTRACT,
        { jobId: preview.job.id, actorUserId: f.staffUser.id, now: T0 },
        tx,
      );
      expect(result.outcome).toBe("failed");
      expect(result.failureReason).toContain("changed since this preview (row 1)");
      expect(await studentByRoll(tx, f.campusA.id, "IMP-302")).toBeNull();
    }));

  it("keeps jobs inside the campus scope: another campus's admin gets 404, HQ can read", () =>
    withRollback(async (tx: Executor) => {
      const f = await seedImportWorld(tx);
      const scopeA = await scopeFor(adminViewer(f.staffUser.id, f.campusA.id), "imports", "write", {
        db: tx,
      });
      const preview = await dryRun(tx, scopeA, f.staffUser.id, T0);

      const otherAdmin = await makeUser(tx, {
        name: "DEMO CA B",
        email: "ca.b@staff.mirai.test",
        status: "active",
      });
      const scopeB = await scopeFor(adminViewer(otherAdmin.id, f.campusB.id), "imports", "write", {
        db: tx,
      });
      await expect(getImportJob(scopeB, preview.job.id, tx)).rejects.toBeInstanceOf(NotFoundError);
      await expect(listImportJobRows(scopeB, preview.job.id, {}, tx)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(buildImportReportCsv(scopeB, preview.job.id, tx)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(
        confirmImportJob(
          scopeB,
          STUDENT_IMPORT_CONTRACT,
          { jobId: preview.job.id, actorUserId: otherAdmin.id },
          tx,
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(getImportJob(scopeA, "not-a-uuid", tx)).rejects.toBeInstanceOf(NotFoundError);
      expect(await listRecentImportJobs(scopeB, {}, tx)).toEqual([]);

      const saScope = await scopeFor(superAdminViewer(f.saUser.id), "imports", "write", { db: tx });
      expect((await getImportJob(saScope, preview.job.id, tx)).campusId).toBe(f.campusA.id);
      expect((await listRecentImportJobs(scopeA, {}, tx)).map((j) => j.id)).toContain(
        preview.job.id,
      );
    }));

  it("the report CSV has a BOM, one row per uploaded row, outcomes, reasons and escaping", () =>
    withRollback(async (tx: Executor) => {
      const f = await seedImportWorld(tx);
      const scope = await scopeFor(adminViewer(f.staffUser.id, f.campusA.id), "imports", "write", {
        db: tx,
      });
      const csv = [
        "roll_no,name,email,year",
        "=SUM(A1),DEMO Formula,c310@students.mirai.test,1",
        "IMP-311,DEMO Valid,c311@students.mirai.test,1",
      ].join("\n");
      const preview = await runDryRunImport(
        scope,
        STUDENT_IMPORT_CONTRACT,
        { fileName: "r.csv", bytes: csv, actorUserId: f.staffUser.id, now: T0 },
        tx,
      );
      const report = await buildImportReportCsv(scope, preview.job.id, tx);
      const bytes = new Uint8Array(await new Response(report.stream).arrayBuffer());
      expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const text = new TextDecoder().decode(bytes.slice(3));
      const lines = text.trim().split("\n");
      expect(lines[0]).toBe(
        "row_no,roll_no,planned_action,outcome,changes,errors,activation_email",
      );
      expect(lines).toHaveLength(2 + 2); // key header + human header + 2 rows
      expect(text).toContain("rejected");
      expect(text).toContain("'=SUM(A1)"); // roll_no cell escaped against formula injection
      expect(text).not.toMatch(/(^|,)=SUM/m);
      expect(text).toContain("rejected");
      expect(text).toContain("will be created");
      expect(report.rowCount).toBe(2);
    }));

  it("queues capped activation jobs transactionally and reports queued without claiming delivery", () =>
    withRollback(async (tx: Executor) => {
      const f = await seedImportWorld(tx);
      const scope = await scopeFor(adminViewer(f.staffUser.id, f.campusA.id), "imports", "write", {
        db: tx,
      });
      const preview = await dryRun(tx, scope, f.staffUser.id, T0);
      await expect(
        sendImportActivationEmails(
          scope,
          { jobId: preview.job.id, actorUserId: f.staffUser.id, secret: "s" },
          tx,
        ),
      ).rejects.toThrow(/after the import has been applied/);
      await confirmImportJob(
        scope,
        STUDENT_IMPORT_CONTRACT,
        { jobId: preview.job.id, actorUserId: f.staffUser.id, now: T0 },
        tx,
      );
      const first = await sendImportActivationEmails(
        scope,
        { jobId: preview.job.id, actorUserId: f.staffUser.id, secret: "s", limit: 1, now: T0 },
        tx,
      );
      expect(first).toMatchObject({ queued: 1, remaining: 1 });
      const second = await sendImportActivationEmails(
        scope,
        { jobId: preview.job.id, actorUserId: f.staffUser.id, secret: "s", now: T0 },
        tx,
      );
      expect(second).toMatchObject({ queued: 1, remaining: 0 });
      const rows = await listImportJobRows(scope, preview.job.id, { action: "create" }, tx);
      expect(rows.rows.map((r) => r.activationOutcome)).toEqual(["queued", "queued"]);
      expect((await getImportJob(scope, preview.job.id, tx)).activation).toEqual({
        queued: 2,
        skipped: 0,
        sent: 0,
        failed: 0,
        rateLimited: 0,
      });
      const queued = await tx.execute<{ data: unknown }>(
        sql`SELECT data FROM pgboss.job WHERE name = 'email.send' AND data->>'importJobId' = ${preview.job.id}`,
      );
      expect(queued.rows).toHaveLength(2);
      expect(JSON.stringify(queued.rows)).not.toContain("students.mirai.test");
      await expect(
        sendImportActivationEmails(
          scope,
          { jobId: preview.job.id, actorUserId: f.staffUser.id, secret: "s" },
          tx,
        ),
      ).rejects.toThrow(/no new students waiting/);
    }));

  it("rate-limits bulk activation runs per admin", () =>
    withRollback(async (tx: Executor) => {
      const f = await seedImportWorld(tx);
      const scope = await scopeFor(adminViewer(f.staffUser.id, f.campusA.id), "imports", "write", {
        db: tx,
      });
      const preview = await dryRun(tx, scope, f.staffUser.id, T0);
      await confirmImportJob(
        scope,
        STUDENT_IMPORT_CONTRACT,
        { jobId: preview.job.id, actorUserId: f.staffUser.id, now: T0 },
        tx,
      );
      const key = hashRateLimitKey("import-activation-run", f.staffUser.id, "s");
      for (let i = 0; i < IMPORT_ACTIVATION_RUNS_PER_HOUR; i++) {
        await consume(key, IMPORT_ACTIVATION_RUNS_PER_HOUR, 3600, { db: tx, now: T0 });
      }
      await expect(
        sendImportActivationEmails(
          scope,
          {
            jobId: preview.job.id,
            actorUserId: f.staffUser.id,
            secret: "s",
            now: T0,
          },
          tx,
        ),
      ).rejects.toThrow(/batches of activation emails in the last hour/);
    }));
});

describe("Student import handle columns (Prompt 10.2, IMP-01)", () => {
  const T0 = new Date("2026-11-27T11:00:00.000Z");

  it("creates, changes, clears and refuses handles; conflicts reject the row; apply writes external_account", () =>
    withRollback(async (tx: Executor) => {
      const f = await seedImportWorld(tx);
      // IMP-001 holds LeetCode "imp_one" and GitHub "imp-one"; the foreign student holds "far_away".
      await tx.insert(schema.externalAccount).values([
        {
          studentId: f.s1.id,
          platform: "leetcode",
          handle: "imp_one",
          handleNormalized: "imp_one",
          profileUrl: "https://leetcode.com/u/imp_one/",
        },
        {
          studentId: f.s1.id,
          platform: "github",
          handle: "imp-one",
          handleNormalized: "imp-one",
          profileUrl: "https://github.com/imp-one",
        },
        {
          studentId: f.foreignStudent.id,
          platform: "codeforces",
          handle: "far_away",
          handleNormalized: "far_away",
          profileUrl: "https://codeforces.com/profile/far_away",
        },
      ]);
      const scope = await scopeFor(adminViewer(f.staffUser.id, f.campusA.id), "imports", "write", {
        db: tx,
      });

      const csv = [
        "roll_no,name,email,year,section,github,linkedin,leetcode,codeforces,codechef,gfg,hackerrank",
        // 1: create with handles
        "IMP-401,DEMO Handles,h401@students.mirai.test,1,A,https://github.com/demo-401,linkedin.com/in/demo-401,demo_401,,demo_401,,",
        // 2: update IMP-001: change LeetCode, clear GitHub, add HackerRank (handle-only change)
        `IMP-001,,,,,${CLEAR_TOKEN},,leetcode.com/u/imp_one_new/,,,,hackerrank.com/imp_one`,
        // 3: IMP-003 claims IMP-001's current GitHub → conflict (same campus: roll shown)
        "IMP-003,,,,,IMP-ONE,,,,,,",
        // 4: IMP-002 claims the foreign student's Codeforces handle → conflict (other campus)
        "IMP-002,,,,,,,,FAR_AWAY,,,",
        // 5 + 6: the same GFG handle twice in the file → both rejected
        "IMP-402,DEMO Dup A,h402@students.mirai.test,1,A,,,,,,dup_gfg,",
        "IMP-403,DEMO Dup B,h403@students.mirai.test,1,A,,,,,,DUP_GFG,",
        // 7: a GitHub URL in the leetcode column → wrong-platform row error
        "IMP-404,DEMO Wrong,h404@students.mirai.test,1,A,,,https://github.com/x,,,,",
      ].join("\n");

      const preview = await runDryRunImport(
        scope,
        STUDENT_IMPORT_CONTRACT,
        { fileName: "handles.csv", bytes: csv, actorUserId: f.staffUser.id, now: T0 },
        tx,
      );
      expect(preview.summary).toMatchObject({ createCount: 1, updateCount: 1, rejectCount: 5 });
      // The dry run writes no handles.
      const [beforeCount] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.externalAccount);
      expect(beforeCount?.n).toBe(3);

      const { rows } = await listImportJobRows(scope, preview.job.id, {}, tx);
      const byRow = new Map(rows.map((r) => [r.rowNo, r]));
      expect(byRow.get(2)?.diff).toEqual([
        { field: "github", label: "GitHub", kind: "clear", before: "imp-one", after: null },
        {
          field: "leetcode",
          label: "LeetCode",
          kind: "change",
          before: "imp_one",
          after: "imp_one_new",
        },
        { field: "hackerrank", label: "HackerRank", kind: "set", before: null, after: "imp_one" },
      ]);
      expect(byRow.get(3)?.errors[0]).toMatchObject({ field: "github", code: "handle_conflict" });
      expect(byRow.get(3)?.errors[0]?.message).toMatch(/already linked to student IMP-001/);
      expect(byRow.get(4)?.errors[0]?.message).toMatch(/student on another campus/);
      expect(byRow.get(4)?.errors[0]?.message).not.toMatch(/IMP-999/);
      expect(byRow.get(5)?.errors[0]).toMatchObject({ code: "duplicate_handle_in_file" });
      expect(byRow.get(6)?.errors[0]).toMatchObject({ code: "duplicate_handle_in_file" });
      expect(byRow.get(7)?.errors[0]).toMatchObject({ field: "leetcode" });
      expect(byRow.get(7)?.errors[0]?.message).toMatch(/GitHub link/);

      const result = await confirmImportJob(
        scope,
        STUDENT_IMPORT_CONTRACT,
        {
          jobId: preview.job.id,
          actorUserId: f.staffUser.id,
          now: new Date(T0.getTime() + 60_000),
        },
        tx,
      );
      expect(result).toMatchObject({ outcome: "applied", appliedRows: 2, createdCount: 1 });

      const created = await studentByRoll(tx, f.campusA.id, "IMP-401");
      const createdAccounts = await tx
        .select()
        .from(schema.externalAccount)
        .where(eq(schema.externalAccount.studentId, created!.id));
      expect(
        createdAccounts.map((a) => [a.platform, a.handle, a.active, a.ownershipVerifiedAt]).sort(),
      ).toEqual([
        ["codechef", "demo_401", true, null],
        ["github", "demo-401", true, null],
        ["leetcode", "demo_401", true, null],
      ]);
      const [createdProfile] = await tx
        .select()
        .from(schema.studentProfile)
        .where(eq(schema.studentProfile.studentId, created!.id));
      expect(createdProfile).toMatchObject({
        githubUrl: "https://github.com/demo-401",
        linkedinUrl: "https://www.linkedin.com/in/demo-401",
      });

      const s1Accounts = await tx
        .select()
        .from(schema.externalAccount)
        .where(eq(schema.externalAccount.studentId, f.s1.id));
      expect(s1Accounts.map((a) => [a.platform, a.handleNormalized, a.active]).sort()).toEqual([
        ["github", "imp-one", false],
        ["hackerrank", "imp_one", true],
        ["leetcode", "imp_one", false],
        ["leetcode", "imp_one_new", true],
      ]);
      // A handle-only update leaves the roster and enrolment untouched.
      const s1 = await studentByRoll(tx, f.campusA.id, "IMP-001");
      expect(s1?.fullName).toBe("Existing One");
      const s1Enrolments = await tx
        .select()
        .from(schema.enrolment)
        .where(eq(schema.enrolment.studentId, f.s1.id));
      expect(s1Enrolments).toHaveLength(1);
    }));
});
