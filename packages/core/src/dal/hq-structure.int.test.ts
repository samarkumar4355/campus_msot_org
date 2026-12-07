// Prompt 7.2 integration tests: archive preconditions, slug immutability, the "mark current"
// proposal and its application, section delete guard, and the HQ-only scope check.
import { and, eq } from "drizzle-orm";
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

import { ForbiddenError, scopeFor, type AuthenticatedViewer, type Scope } from "../authz";
import {
  createBatch,
  createSection,
  deleteSection,
  getCampusArchiveBlockers,
  getHqCampusBySlug,
  listHqCampusBatches,
  listHqCampuses,
  listHqCampusSections,
  proposeSessionCurrent,
  setBatchYear,
  setCampusStatus,
  setCurrentSession,
  updateCampus,
} from "./hq-structure";
import { RuleViolationError } from "./rules";

function viewer(grants: AuthenticatedViewer["grants"]): AuthenticatedViewer {
  return {
    authenticated: true,
    userId: "00000000-0000-7000-8000-000000000001",
    email: "hq@hq.mirai.test",
    name: "HQ",
    emailVerified: true,
    twoFactorEnabled: true,
    session: { id: "s", createdAt: new Date(), lastActiveAt: null, reauthAt: null },
    grants,
  };
}

const saViewer = viewer([{ id: "g", role: "super_admin", campusId: null, title: null }]);
const hqScope = (db: Executor): Promise<Scope> => scopeFor(saViewer, "tenancy", "write", { db });

const campusInput = (slug: string) => ({
  name: "DEMO Pune",
  slug,
  displayLabel: null,
  city: "Pune",
  state: "Maharashtra",
  description: null,
  status: "active" as const,
});

async function expectRule(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(RuleViolationError);
  expect((error as RuleViolationError).code).toBe(code);
  return error as RuleViolationError;
}

describe("HQ structure: archive preconditions (plan.md §11.1, §19.2)", () => {
  it("blocks archive while active/invited students or active admin grants exist, then allows it", () =>
    withRollback(async (db) => {
      const campus = await makeCampus(db);
      const s1 = await makeStudent(db, campus.id, { status: "active" });
      await makeStudent(db, campus.id, { status: "invited" });
      await makeStudent(db, campus.id, { status: "graduated" }); // does not block
      const admin = await makeUser(db);
      const [grant] = await db
        .insert(schema.roleAssignment)
        .values({
          userId: admin.id,
          role: "campus_admin",
          campusId: campus.id,
          title: "campus_manager",
        })
        .returning();

      expect(await getCampusArchiveBlockers(db, campus.id)).toEqual({
        activeStudents: 2,
        activeAdminGrants: 1,
      });
      const error = await expectRule(
        setCampusStatus(db, campus.id, "archived"),
        "campus_archive_blocked",
      );
      expect(error.message).toContain("2 active or invited students");
      expect(error.message).toContain("1 active campus-admin grant");

      // Resolve: deactivate students and revoke the grant.
      await db
        .update(schema.student)
        .set({ status: "inactive", deactivatedAt: new Date() })
        .where(eq(schema.student.campusId, campus.id));
      await db
        .update(schema.roleAssignment)
        .set({ revokedAt: new Date() })
        .where(eq(schema.roleAssignment.id, grant!.id));

      const result = await setCampusStatus(db, campus.id, "archived");
      expect(result.after.status).toBe("archived");
      expect(result.blockers).toEqual({ activeStudents: 0, activeAdminGrants: 0 });
      void s1;

      // Archived is read-only: edits are refused; restore returns it to inactive.
      await expectRule(updateCampus(db, campus.id, campusInput(campus.slug)), "campus_archived");
      await expectRule(
        createBatch(db, campus.id, {
          startYear: 2030,
          endYear: 2034,
          programId: null,
          label: null,
          status: "active",
        }),
        "campus_archived",
      );
      await expectRule(setCampusStatus(db, campus.id, "active"), "campus_archived");
      expect((await setCampusStatus(db, campus.id, "inactive")).after.status).toBe("inactive");
    }));
});

describe("HQ structure: slug immutability", () => {
  it("allows a slug change before students exist and refuses it afterwards", () =>
    withRollback(async (db) => {
      const campus = await makeCampus(db, { slug: "demo-pune-a" });
      const renamed = await updateCampus(db, campus.id, campusInput("demo-pune-b"));
      expect(renamed.before.slug).toBe("demo-pune-a");
      expect(renamed.after.slug).toBe("demo-pune-b");

      await makeStudent(db, campus.id);
      await expectRule(
        updateCampus(db, campus.id, campusInput("demo-pune-c")),
        "campus_slug_immutable",
      );
      // Other fields still change while the slug stays.
      const edited = await updateCampus(db, campus.id, {
        ...campusInput("demo-pune-b"),
        name: "DEMO Pune 2",
      });
      expect(edited.after).toMatchObject({ slug: "demo-pune-b", name: "DEMO Pune 2" });
    }));

  it("refuses a slug already used by another campus (case-insensitive)", () =>
    withRollback(async (db) => {
      await makeCampus(db, { slug: "demo-taken" });
      const other = await makeCampus(db);
      await expectRule(updateCampus(db, other.id, campusInput("DEMO-TAKEN")), "campus_slug_taken");
    }));
});

describe("HQ structure: marking a session current", () => {
  it("proposes year + 1 from the current session, derives unmapped batches, flags finished ones, and applies only confirmed rows", () =>
    withRollback(async (db) => {
      const scope = await hqScope(db);
      await db.update(schema.academicSession).set({ isCurrent: false });
      const current = await makeSession(db, {
        label: "2090-91",
        startsOn: "2090-07-01",
        endsOn: "2091-06-30",
        isCurrent: true,
      });
      const next = await makeSession(db, {
        label: "2091-92",
        startsOn: "2091-07-01",
        endsOn: "2092-06-30",
      });
      const campus = await makeCampus(db);
      const archivedCampus = await makeCampus(db, { status: "archived" });
      const mapped = await makeBatch(db, campus.id, { startYear: 2089, endYear: 2093 });
      const unmapped = await makeBatch(db, campus.id, { startYear: 2091, endYear: 2095 });
      const finishing = await makeBatch(db, campus.id, { startYear: 2087, endYear: 2091 });
      const closed = await makeBatch(db, campus.id, {
        startYear: 2088,
        endYear: 2092,
        status: "graduated",
      });
      const hidden = await makeBatch(db, archivedCampus.id, { startYear: 2090, endYear: 2094 });
      await db.insert(schema.batchSessionYear).values([
        { batchId: mapped.id, sessionId: current.id, yearOfStudy: 2 },
        { batchId: finishing.id, sessionId: current.id, yearOfStudy: 4 },
      ]);

      const proposal = await proposeSessionCurrent(scope, next.id, db);
      expect(proposal.previous?.id).toBe(current.id);
      const byBatch = new Map(proposal.rows.map((r) => [r.batchId, r]));
      expect(byBatch.get(mapped.id)).toMatchObject({
        currentYear: 2,
        proposedYear: 3,
        outOfRange: false,
      });
      expect(byBatch.get(unmapped.id)).toMatchObject({
        currentYear: null,
        proposedYear: 1,
        outOfRange: false,
      });
      expect(byBatch.get(finishing.id)).toMatchObject({ proposedYear: 5, outOfRange: true });
      expect(byBatch.has(closed.id)).toBe(false); // not active
      expect(byBatch.has(hidden.id)).toBe(false); // archived campus

      // Proposing writes nothing.
      const [stillCurrent] = await db
        .select({ isCurrent: schema.academicSession.isCurrent })
        .from(schema.academicSession)
        .where(eq(schema.academicSession.id, current.id));
      expect(stillCurrent?.isCurrent).toBe(true);

      // HQ confirms two rows (one edited) and leaves the finished batch out.
      const applied = await setCurrentSession(db, next.id, [
        { batchId: mapped.id, yearOfStudy: 3 },
        { batchId: unmapped.id, yearOfStudy: 1 },
      ]);
      expect(applied.previousSessionId).toBe(current.id);
      const sessions = await db
        .select({ id: schema.academicSession.id, isCurrent: schema.academicSession.isCurrent })
        .from(schema.academicSession)
        .where(eq(schema.academicSession.isCurrent, true));
      expect(sessions).toEqual([{ id: next.id, isCurrent: true }]);
      const rows = await db
        .select()
        .from(schema.batchSessionYear)
        .where(eq(schema.batchSessionYear.sessionId, next.id));
      expect(rows.map((r) => [r.batchId, r.yearOfStudy]).sort()).toEqual(
        [
          [mapped.id, 3],
          [unmapped.id, 1],
        ].sort(),
      );

      await expectRule(setCurrentSession(db, next.id, []), "session_already_current");
      await expectRule(
        setCurrentSession(db, current.id, [{ batchId: hidden.id, yearOfStudy: 1 }]),
        "session_unknown_batch",
      );
    }));

  it("sets and clears a single year-of-study cell", () =>
    withRollback(async (db) => {
      const campus = await makeCampus(db);
      const b = await makeBatch(db, campus.id);
      const s = await makeSession(db);
      expect(
        await setBatchYear(db, { batchId: b.id, sessionId: s.id, yearOfStudy: 2 }),
      ).toMatchObject({ before: null, after: 2 });
      expect(
        await setBatchYear(db, { batchId: b.id, sessionId: s.id, yearOfStudy: 3 }),
      ).toMatchObject({ before: 2, after: 3 });
      expect(
        await setBatchYear(db, { batchId: b.id, sessionId: s.id, yearOfStudy: null }),
      ).toMatchObject({ before: 3, after: null });
      const left = await db
        .select()
        .from(schema.batchSessionYear)
        .where(
          and(
            eq(schema.batchSessionYear.batchId, b.id),
            eq(schema.batchSessionYear.sessionId, s.id),
          ),
        );
      expect(left).toHaveLength(0);
    }));
});

describe("HQ structure: batches and sections", () => {
  it("rejects duplicate batches and sections, refuses a batch from another campus, and protects used sections", () =>
    withRollback(async (db) => {
      const campus = await makeCampus(db);
      const other = await makeCampus(db);
      const input = {
        startYear: 2032,
        endYear: 2036,
        programId: null,
        label: null,
        status: "active" as const,
      };
      const created = await createBatch(db, campus.id, input);
      expect(created.label).toBe("2032–2036");
      await expectRule(createBatch(db, campus.id, input), "batch_duplicate");
      await expectRule(createBatch(db, campus.id, { ...input, endYear: 2032 }), "batch_years");

      const sec = await createSection(db, { campusId: campus.id, batchId: created.id, code: "A" });
      await expectRule(
        createSection(db, { campusId: campus.id, batchId: created.id, code: "a" }),
        "section_duplicate",
      );
      // A stale or tampered form naming another campus's batch → 404, not a cross-campus write.
      await expect(
        createSection(db, { campusId: other.id, batchId: created.id, code: "B" }),
      ).rejects.toThrow(/Batch not found/);

      const s = await makeStudent(db, campus.id);
      const used = await makeSection(db, created.id, "C");
      await db.insert(schema.enrolment).values({
        studentId: s.id,
        batchId: created.id,
        sectionId: used.id,
        startsOn: "2032-07-01",
        reason: "admission",
      });
      await expectRule(deleteSection(db, used.id), "section_in_use");
      expect((await deleteSection(db, sec.id)).code).toBe("A");
    }));
});

describe("HQ structure: scope", () => {
  it("only accepts the Super Admin's global scope and reports counts", () =>
    withRollback(async (db) => {
      const campus = await makeCampus(db, { slug: "demo-scope" });
      await makeStudent(db, campus.id, { status: "active" });
      const scope = await hqScope(db);
      const row = await getHqCampusBySlug(scope, "DEMO-SCOPE", db);
      expect(row).toMatchObject({ studentCount: 1, activeStudentCount: 1, activeAdminCount: 0 });
      expect(await listHqCampuses(scope, { campusId: campus.id }, db)).toHaveLength(1);

      const caViewer = viewer([
        { id: "c", role: "campus_admin", campusId: campus.id, title: "campus_manager" },
      ]);
      const caScope = await scopeFor(caViewer, "students", "read", { db });
      await expect(listHqCampuses(caScope, {}, db)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(scopeFor(caViewer, "tenancy", "write", { db })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }));
});

describe("HQ structure: batch and section counts", () => {
  it("counts sections and active enrolments per batch and per section", () =>
    withRollback(async (db) => {
      const scope = await hqScope(db);
      const campus = await makeCampus(db);
      const b1 = await makeBatch(db, campus.id, { startYear: 2040, endYear: 2044 });
      const b2 = await makeBatch(db, campus.id, { startYear: 2041, endYear: 2045 });
      const a = await makeSection(db, b1.id, "A");
      await makeSection(db, b1.id, "B");
      const s = await makeStudent(db, campus.id);
      await db.insert(schema.enrolment).values({
        studentId: s.id,
        batchId: b1.id,
        sectionId: a.id,
        startsOn: "2040-07-01",
        reason: "admission",
      });

      const batches = await listHqCampusBatches(scope, campus.id, db);
      expect(batches.find((b) => b.id === b1.id)).toMatchObject({
        sectionCount: 2,
        activeEnrolmentCount: 1,
      });
      expect(batches.find((b) => b.id === b2.id)).toMatchObject({
        sectionCount: 0,
        activeEnrolmentCount: 0,
      });
      const sections = await listHqCampusSections(scope, campus.id, db);
      expect(sections.find((x) => x.id === a.id)).toMatchObject({
        activeEnrolmentCount: 1,
        totalEnrolmentCount: 1,
      });
      expect(sections.find((x) => x.code === "B")).toMatchObject({
        activeEnrolmentCount: 0,
        totalEnrolmentCount: 0,
      });
    }));
});
