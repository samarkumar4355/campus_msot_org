import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { withRollback } from "@campus-msot/db/test-harness";

import { scopeFor, type Viewer } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { queuedStudentRecomputes } from "../scoring/test-queue";
import {
  createAcademicImportContract,
  runDryRunImport,
  confirmImportJob,
  getImportJob,
  listImportJobRows,
  listRecentImportJobs,
  buildImportReportCsv,
  STUDENT_IMPORT_CONTRACT,
  uploadAcademicImportAction,
  confirmAcademicImportAction,
} from "./index";

const deps = (db: Executor, viewer: Viewer) => ({ db, getViewer: () => Promise.resolve(viewer) });
async function setup(db: Executor) {
  const world = await seedAuthzFixtures(db);
  const [session] = await db
    .insert(schema.academicSession)
    .values({
      label: "ACADEMIC IMPORT",
      startsOn: "2026-01-01",
      endsOn: "2026-12-31",
      isCurrent: true,
    })
    .returning();
  if (!session) throw new Error("Session missing");
  await db
    .insert(schema.batchSessionYear)
    .values({ batchId: world.batches.G1.id, sessionId: session.id, yearOfStudy: 1 });
  // The campus manager of campus G runs SGPA imports; campus J's manager is another campus.
  const scope = await scopeFor(world.fixtures.caG.viewer, "imports", "write", { db });
  const admin = scope;
  const other = await scopeFor(world.fixtures.caJ.viewer, "imports", "write", { db });
  const viewer = world.fixtures.stuG1.viewer;
  if (!viewer.student) throw new Error("Student missing");
  const options = { batchId: world.batches.G1.id, sessionId: session.id };
  const csv = `roll_no,semester_no,sgpa\n${viewer.student.rollNo},1,8.5\n`;
  const input = {
    fileName: "sgpa.csv",
    bytes: new TextEncoder().encode(csv),
    campusId: world.campuses.G.id,
    actorUserId: world.fixtures.caG.userId!,
  };
  return { ...world, scope, admin, other, options, input, session, rollNo: viewer.student.rollNo };
}
describe("SGPA CSV import", () => {
  it("rejects a stale SGPA preview after the value changed underneath it", () =>
    withRollback(async (db) => {
      const w = await setup(db);
      const contract = createAcademicImportContract(w.options);
      const preview = await runDryRunImport(w.scope, contract, w.input, db);
      await db.insert(schema.semesterResult).values({
        studentId: w.fixtures.stuG1.studentId!,
        updatedBy: w.input.actorUserId,
        sessionId: w.session.id,
        semesterNo: 1,
        sgpa: "7",
      });
      expect(
        (
          await confirmImportJob(
            w.scope,
            contract,
            { jobId: preview.job.id, actorUserId: w.input.actorUserId },
            db,
          )
        ).outcome,
      ).toBe("failed");
      const [result] = await db
        .select()
        .from(schema.semesterResult)
        .where(eq(schema.semesterResult.studentId, w.fixtures.stuG1.studentId!));
      expect(result?.sgpa).toBe("7.00");
    }));
  it("previews without domain writes, commits audited values and denies campus access to jobs, rows and reports", () =>
    withRollback(async (db) => {
      const w = await setup(db);
      const contract = createAcademicImportContract(w.options);
      const preview = await runDryRunImport(w.scope, contract, w.input, db);
      expect(preview.plannedRows[0]?.diff).toEqual([
        expect.objectContaining({ field: "sgpa", before: null, after: "8.5" }),
      ]);
      expect(await db.select().from(schema.semesterResult)).toHaveLength(0);
      expect((await getImportJob(w.scope, preview.job.id, db)).context).toEqual(w.options);
      for (const read of [
        () => getImportJob(w.other, preview.job.id, db),
        () => listImportJobRows(w.other, preview.job.id, {}, db),
        () => buildImportReportCsv(w.other, preview.job.id, db),
      ])
        await expect(read()).rejects.toMatchObject({ status: 404 });
      expect(await listRecentImportJobs(w.other, {}, db)).toEqual([]);
      const result = await confirmAcademicImportAction(
        { jobId: preview.job.id },
        deps(db, w.fixtures.caG.viewer),
      );
      expect(result.outcome).toBe("applied");
      expect(await queuedStudentRecomputes(db, w.fixtures.stuG1.studentId!)).toBe(1);
      const [semester] = await db.select().from(schema.semesterResult);
      expect(semester?.sgpa).toBe("8.50");
      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityType, "academic_cell"));
      expect(audits).toHaveLength(1);
      expect(
        audits.every(
          (a) =>
            typeof a.meta === "object" &&
            a.meta !== null &&
            "source" in a.meta &&
            a.meta.source === "import",
        ),
      ).toBe(true);
    }));
  it("rejects duplicate identities, wrong batch, invalid rows, and rolls back every value and audit on injected apply failure", () =>
    withRollback(async (db) => {
      const w = await setup(db);
      const contract = createAcademicImportContract(w.options);
      const duplicate = await runDryRunImport(
        w.scope,
        contract,
        { ...w.input, bytes: `roll_no,semester_no,sgpa\n${w.rollNo},1,8\n${w.rollNo},1,9\n` },
        db,
      );
      expect(duplicate.summary.rejectCount).toBe(2);
      await expect(
        confirmImportJob(
          w.scope,
          contract,
          { jobId: duplicate.job.id, actorUserId: w.input.actorUserId },
          db,
        ),
      ).rejects.toThrow("Fix every rejected row");
      const preview = await runDryRunImport(w.scope, contract, w.input, db);
      const result = await confirmImportJob(
        w.scope,
        contract,
        {
          jobId: preview.job.id,
          actorUserId: w.input.actorUserId,
          hooks: {
            afterRow: () => {
              throw new Error("injected rollback");
            },
          },
        },
        db,
      );
      expect(result.outcome).toBe("failed");
      expect(await db.select().from(schema.semesterResult)).toHaveLength(0);
      expect(
        await db
          .select()
          .from(schema.auditLog)
          .where(eq(schema.auditLog.entityType, "academic_cell")),
      ).toHaveLength(0);
      const invalid = await runDryRunImport(
        w.scope,
        contract,
        { ...w.input, bytes: `roll_no,semester_no,sgpa\n${w.rollNo},1,11\nMISSING,1,8\n` },
        db,
      );
      expect(invalid.summary.rejectCount).toBe(2);
    }));
  it("imports SGPA for several semesters and refuses removed mark columns", () =>
    withRollback(async (db) => {
      const w = await setup(db);
      const contract = createAcademicImportContract(w.options);
      const p = await runDryRunImport(
        w.scope,
        contract,
        { ...w.input, bytes: `roll_no,semester_no,sgpa\n${w.rollNo},1,9.2\n${w.rollNo},2,8.8\n` },
        db,
      );
      expect(p.summary.rejectCount).toBe(0);
      expect(
        (
          await confirmImportJob(
            w.scope,
            contract,
            { jobId: p.job.id, actorUserId: w.input.actorUserId },
            db,
          )
        ).outcome,
      ).toBe("applied");
      expect(await db.select().from(schema.semesterResult)).toHaveLength(2);
      for (const column of ["cgpa", "tenth_pct", "attendance_pct", "score"])
        await expect(
          runDryRunImport(
            w.scope,
            STUDENT_IMPORT_CONTRACT,
            { ...w.input, bytes: `roll_no,${column}\n${w.rollNo},1\n` },
            db,
          ),
        ).rejects.toThrow("keeps only SGPA");
      await expect(
        runDryRunImport(
          w.scope,
          contract,
          { ...w.input, bytes: `roll_no,semester_no,sgpa,cgpa\n${w.rollNo},1,9,8\n` },
          db,
        ),
      ).rejects.toThrow("Unknown column: cgpa");
    }));
  it("AC-IMP-03 keeps SGPA out of the roster import and rejects HQ, other campuses, students and stale authentication", () =>
    withRollback(async (db) => {
      const w = await setup(db);
      await expect(
        runDryRunImport(
          w.admin,
          STUDENT_IMPORT_CONTRACT,
          { ...w.input, bytes: `roll_no,sgpa\n${w.rollNo},\n` },
          db,
        ),
      ).rejects.toThrow("dedicated SGPA import");
      expect(await db.select().from(schema.importJob)).toHaveLength(0);
      await expect(
        uploadAcademicImportAction(
          { ...w.input, options: w.options },
          deps(db, w.fixtures.caG.viewer),
        ),
      ).rejects.toMatchObject({ status: 422 });
      const input = {
        campusId: w.input.campusId,
        fileName: w.input.fileName,
        bytes: w.input.bytes,
        options: w.options,
      };
      const job = await uploadAcademicImportAction(input, deps(db, w.fixtures.caG.viewer));
      // HQ is view-only; campus J's manager cannot touch campus G; students are denied.
      for (const id of ["sa", "caJ", "stuG1", "anon"] as const) {
        const status = id === "anon" ? 401 : id === "caJ" ? (expect.any(Number) as number) : 403;
        await expect(
          uploadAcademicImportAction(input, deps(db, w.fixtures[id].viewer)),
        ).rejects.toMatchObject({ status });
        await expect(
          confirmAcademicImportAction(job, deps(db, w.fixtures[id].viewer)),
        ).rejects.toMatchObject({ status });
      }
      const viewer = w.fixtures.caG.viewer;
      if (!viewer.authenticated) throw new Error("Missing viewer");
      await expect(
        confirmAcademicImportAction(
          job,
          deps(db, {
            ...viewer,
            session: { ...viewer.session, createdAt: new Date(0), reauthAt: null },
          }),
        ),
      ).rejects.toMatchObject({ name: "FreshAuthRequiredError" });
      expect(await db.select().from(schema.semesterResult)).toHaveLength(0);
    }));
});
