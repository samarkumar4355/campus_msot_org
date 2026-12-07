// Prompt 8.2 integration tests: scoped SQL student lists, filters, sorting, pagination,
// profileCompletion %, DS-4 default exclusion, audience projection, and DS-1 cross-campus rejection.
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

import { ANONYMOUS_VIEWER, ForbiddenError, scopeFor, type AuthenticatedViewer } from "../authz";
import { STUDENT_LIST_DEFINITION } from "../list";
import { getStudentFilterOptions, listStudents } from "./students";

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
    session: { id: "s1", createdAt: new Date(), lastActiveAt: new Date(), reauthAt: null },
    grants: [{ id: "g1", role: "campus_admin", campusId, title }],
  };
}

function superAdminViewer(userId: string): AuthenticatedViewer {
  return {
    authenticated: true,
    userId,
    email: "sa@hq.mirai.test",
    name: "HQ",
    emailVerified: true,
    twoFactorEnabled: true,
    session: { id: "s2", createdAt: new Date(), lastActiveAt: new Date(), reauthAt: null },
    grants: [{ id: "g2", role: "super_admin", campusId: null, title: null }],
  };
}

async function seedFixture(db: Executor) {
  const c1 = await makeCampus(db, { slug: "list-c1", name: "Campus Alpha" });
  const c2 = await makeCampus(db, { slug: "list-c2", name: "Campus Beta" });

  await db
    .update(schema.academicSession)
    .set({ isCurrent: false })
    .where(eq(schema.academicSession.isCurrent, true));
  const [curSession] = await db
    .insert(schema.academicSession)
    .values({
      label: "2098-99",
      startsOn: "2098-07-01",
      endsOn: "2099-06-30",
      isCurrent: true,
    })
    .returning();

  const b1 = await makeBatch(db, c1.id, { startYear: 2026, endYear: 2030, label: "2026–2030" });
  const b2 = await makeBatch(db, c1.id, { startYear: 2025, endYear: 2029, label: "2025–2029" });
  const bc2 = await makeBatch(db, c2.id, { startYear: 2026, endYear: 2030, label: "2026–2030" });

  await db.insert(schema.batchSessionYear).values([
    { batchId: b1.id, sessionId: curSession!.id, yearOfStudy: 1 },
    { batchId: b2.id, sessionId: curSession!.id, yearOfStudy: 2 },
    { batchId: bc2.id, sessionId: curSession!.id, yearOfStudy: 1 },
  ]);

  const sec1A = await makeSection(db, b1.id, "A");
  const sec1B = await makeSection(db, b1.id, "B");
  const sec2A = await makeSection(db, b2.id, "A");
  const secC2 = await makeSection(db, bc2.id, "C");

  // Student 1: invited, 5/9 fields (56%), Full-stack
  const s1 = await makeStudent(db, c1.id, {
    rollNo: "ALP-002",
    fullName: "Asha Mehta",
    officialEmail: "asha@students.mirai.test",
    phone: "+919000000001",
    status: "invited",
  });
  await db.insert(schema.enrolment).values({
    studentId: s1.id,
    batchId: b1.id,
    sectionId: sec1A.id,
    startsOn: "2026-08-01",
    isActive: true,
    reason: "admission",
  });
  await db.insert(schema.studentProfile).values({ studentId: s1.id, track: "Full-stack" });

  // Student 2: active, 9/9 fields (100%), Backend
  const u2 = await makeUser(db, { email: "bikram@students.mirai.test", status: "active" });
  const s2 = await makeStudent(db, c1.id, {
    rollNo: "ALP-001",
    fullName: "Bikram Rao",
    officialEmail: "bikram@students.mirai.test",
    phone: "+919000000002",
    status: "active",
    userId: u2.id,
    activatedAt: new Date(),
  });
  await db.insert(schema.enrolment).values({
    studentId: s2.id,
    batchId: b2.id,
    sectionId: sec2A.id,
    startsOn: "2025-08-01",
    isActive: true,
    reason: "admission",
  });
  await db.insert(schema.studentProfile).values({
    studentId: s2.id,
    track: "Backend",
    githubUrl: "https://github.com/bikram-demo",
    linkedinUrl: "https://www.linkedin.com/in/bikram-demo",
    resumeUrl: "https://files.mirai.test/bikram.pdf",
  });
  await db.insert(schema.externalAccount).values({
    studentId: s2.id,
    platform: "leetcode",
    handle: "bikram_lc",
    handleNormalized: "bikram_lc",
    profileUrl: "https://leetcode.com/u/bikram_lc/",
    active: true,
  });

  // Student 3: active, 8/9 fields (89%, missing leetcode), Section B, 100%_test literal check
  const u3 = await makeUser(db, { email: "charu@students.mirai.test", status: "active" });
  const s3 = await makeStudent(db, c1.id, {
    rollNo: "ALP-003",
    fullName: "Charu 100% Nair",
    officialEmail: "charu@students.mirai.test",
    phone: "+919000000003",
    status: "active",
    userId: u3.id,
    activatedAt: new Date(),
  });
  await db.insert(schema.enrolment).values({
    studentId: s3.id,
    batchId: b1.id,
    sectionId: sec1B.id,
    startsOn: "2026-08-01",
    isActive: true,
    reason: "admission",
  });
  await db.insert(schema.studentProfile).values({
    studentId: s3.id,
    track: "Full-stack",
    githubUrl: "https://github.com/charu-demo",
    linkedinUrl: "https://www.linkedin.com/in/charu-demo",
    resumeUrl: "https://files.mirai.test/charu.pdf",
  });

  // Student 4: deactivated (DS-4 excluded by default)
  const s4 = await makeStudent(db, c1.id, {
    rollNo: "ALP-004",
    fullName: "Deepak Inactive",
    officialEmail: "deepak@students.mirai.test",
    status: "inactive",
    deactivatedAt: new Date(),
    deactivationReason: "Withdrew",
  });
  await db.insert(schema.enrolment).values({
    studentId: s4.id,
    batchId: b1.id,
    sectionId: sec1A.id,
    startsOn: "2026-08-01",
    isActive: true,
    reason: "admission",
  });

  // Student 5: Campus Beta student (must never leak to Campus Alpha admin)
  const s5 = await makeStudent(db, c2.id, {
    rollNo: "BET-001",
    fullName: "Esha Beta",
    officialEmail: "esha@students.mirai.test",
    status: "active",
  });
  await db.insert(schema.enrolment).values({
    studentId: s5.id,
    batchId: bc2.id,
    sectionId: secC2.id,
    startsOn: "2026-08-01",
    isActive: true,
    reason: "admission",
  });
  await db.insert(schema.studentProfile).values({ studentId: s5.id, track: "Systems" });

  const adminUser = await makeUser(db, { email: "ca@staff.mirai.test", status: "active" });
  const saUser = await makeUser(db, {
    email: "sa@hq.mirai.test",
    status: "active",
    twoFactorEnabled: true,
  });

  return {
    c1,
    c2,
    b1,
    b2,
    bc2,
    s1,
    s2,
    s3,
    s4,
    s5,
    caStaff: adminViewer(adminUser.id, c1.id, "campus_manager"),
    caPres: adminViewer(u2.id, c1.id, "president"),
    sa: superAdminViewer(saUser.id),
  };
}

describe("listStudents DAL (Prompt 8.2)", () => {
  it("enforces campus scope, rejects cross-campus filter, and projects fields per audience", () =>
    withRollback(async (db) => {
      const f = await seedFixture(db);
      const staffScope = await scopeFor(f.caStaff, "students", "read", { db });
      const presScope = await scopeFor(f.caPres, "students", "read", { db });
      const anonScope = await scopeFor(ANONYMOUS_VIEWER, "campus_public", "read", { db });

      // Default list excludes inactive (DS-4) and foreign campus (DS-1).
      const staffRes = await listStudents(staffScope, STUDENT_LIST_DEFINITION.defaults(), db);
      expect(staffRes.total).toBe(3);
      expect(staffRes.rows.map((r) => r.rollNo)).toEqual(["ALP-001", "ALP-002", "ALP-003"]);
      expect(staffRes.rows[0]).toHaveProperty("phone", "+919000000002");
      expect(staffRes.rows[0]).not.toHaveProperty("userId");

      // President (campus_admin_student) never receives phone or deactivationReason.
      const presRes = await listStudents(presScope, STUDENT_LIST_DEFINITION.defaults(), db);
      expect(presRes.total).toBe(3);
      expect(presRes.rows[0]).not.toHaveProperty("phone");
      expect(presRes.rows[0]).not.toHaveProperty("userId");
      expect(presRes.rows[0]).not.toHaveProperty("deactivationReason");

      // Cross-campus campusId filter in DAL is rejected; anonymous scope is rejected.
      await expect(
        listStudents(
          staffScope,
          STUDENT_LIST_DEFINITION.update(STUDENT_LIST_DEFINITION.defaults(), {
            filters: { campusId: f.c2.id },
          }),
          db,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        listStudents(anonScope, STUDENT_LIST_DEFINITION.defaults(), db),
      ).rejects.toBeInstanceOf(ForbiddenError);
    }));

  it("applies every filter in SQL including DS-4 status, completion %, and ILIKE escaping", () =>
    withRollback(async (db) => {
      const f = await seedFixture(db);
      const staffScope = await scopeFor(f.caStaff, "students", "read", { db });
      const def = STUDENT_LIST_DEFINITION;
      const base = def.defaults();

      // Status filter reveals deactivated student.
      const inactive = await listStudents(
        staffScope,
        def.update(base, { filters: { status: ["inactive"] } }),
        db,
      );
      expect(inactive.rows.map((r) => r.rollNo)).toEqual(["ALP-004"]);
      expect(inactive.rows[0]?.deactivationReason).toBe("Withdrew");

      // Batch, year, section, track filters.
      const byBatch = await listStudents(
        staffScope,
        def.update(base, { filters: { batch: f.b2.id } }),
        db,
      );
      expect(byBatch.rows.map((r) => r.rollNo)).toEqual(["ALP-001"]);

      const byYear = await listStudents(staffScope, def.update(base, { filters: { year: 2 } }), db);
      expect(byYear.rows.map((r) => r.rollNo)).toEqual(["ALP-001"]);

      const bySection = await listStudents(
        staffScope,
        def.update(base, { filters: { section: "B" } }),
        db,
      );
      expect(bySection.rows.map((r) => r.rollNo)).toEqual(["ALP-003"]);

      const byTrack = await listStudents(
        staffScope,
        def.update(base, { filters: { track: "Full-stack" } }),
        db,
      );
      expect(byTrack.rows.map((r) => r.rollNo)).toEqual(["ALP-002", "ALP-003"]);

      // Completion % and filters.
      const complete = await listStudents(
        staffScope,
        def.update(base, { filters: { completion: "complete" } }),
        db,
      );
      expect(complete.rows.map((r) => ({ roll: r.rollNo, pct: r.profileCompletion }))).toEqual([
        { roll: "ALP-001", pct: 100 },
      ]);

      const missingLeetcode = await listStudents(
        staffScope,
        def.update(base, { filters: { completion: "missing_leetcode" } }),
        db,
      );
      expect(
        missingLeetcode.rows.map((r) => ({ roll: r.rollNo, pct: r.profileCompletion })),
      ).toEqual([
        { roll: "ALP-002", pct: 56 },
        { roll: "ALP-003", pct: 89 },
      ]);

      // Search q escapes SQL `%` literally (must match "Charu 100% Nair", not everyone).
      const byPercent = await listStudents(
        staffScope,
        def.update(base, { filters: { q: "100%" } }),
        db,
      );
      expect(byPercent.rows.map((r) => r.rollNo)).toEqual(["ALP-003"]);
    }));

  it("sorts and paginates on the server, and HQ sees and filters all campuses", () =>
    withRollback(async (db) => {
      const f = await seedFixture(db);
      const saScope = await scopeFor(f.sa, "students", "read", { db });
      const def = STUDENT_LIST_DEFINITION;

      const sortedDesc = await listStudents(
        saScope,
        def.update(def.defaults(), {
          pageSize: 2,
          sort: { key: "profileCompletion", dir: "desc" },
        }),
        db,
      );
      expect(sortedDesc.total).toBe(4); // 3 active/invited in c1 + 1 in c2
      expect(sortedDesc.rows.map((r) => r.rollNo)).toEqual(["ALP-001", "ALP-003"]);

      const page2 = await listStudents(
        saScope,
        {
          page: 2,
          pageSize: 2,
          sort: { key: "profileCompletion", dir: "desc" },
          filters: {},
        },
        db,
      );
      expect(page2.rows.map((r) => r.rollNo)).toEqual(["ALP-002", "BET-001"]);

      // HQ campus filter narrows to c2.
      const c2Only = await listStudents(
        saScope,
        def.update(def.defaults(), { filters: { campusId: f.c2.id } }),
        db,
      );
      expect(c2Only.rows.map((r) => r.rollNo)).toEqual(["BET-001"]);

      // Filter options never leak c2's section C or track "Systems" to c1 admin.
      const c1Scope = await scopeFor(f.caStaff, "students", "read", { db });
      const opts = await getStudentFilterOptions(c1Scope, {}, db);
      expect(opts.sections).toEqual(["A", "B"]);
      expect(opts.tracks).toEqual(["Backend", "Full-stack"]);
    }));
});
