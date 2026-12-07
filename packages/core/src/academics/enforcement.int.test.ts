import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { withRollback } from "@campus-msot/db/test-harness";

import { getRegisteredActions, project, scopeFor, type Viewer } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import {
  uploadAcademicImportAction,
  confirmAcademicImportAction,
  runDryRunImport,
  STUDENT_IMPORT_CONTRACT,
} from "../imports";
import { applyAcademicChanges, getAcademicRecord, saveAcademicGridAction } from "./index";

const deps = (db: Executor, viewer: Viewer) => ({ db, getViewer: () => Promise.resolve(viewer) });
async function fixture(db: Executor) {
  const world = await seedAuthzFixtures(db);
  const [session] = await db
    .insert(schema.academicSession)
    .values({ label: "DEMO Academic reads", startsOn: "2026-01-01", endsOn: "2026-12-31" })
    .returning();
  if (!session) throw new Error("Missing fixture");
  const studentId = world.fixtures.stuG1.studentId!;
  const editor = world.fixtures.sa.viewer.userId!;
  await db
    .insert(schema.semesterResult)
    .values({ studentId, semesterNo: 1, sessionId: session.id, sgpa: "8.75", updatedBy: editor });
  return { ...world, session, studentId, editor };
}
async function snapshot(db: Executor) {
  return {
    semesters: await db.select().from(schema.semesterResult).orderBy(schema.semesterResult.id),
    jobs: await db.select().from(schema.importJob).orderBy(schema.importJob.id),
    rows: await db.select().from(schema.importJobRow).orderBy(schema.importJobRow.id),
  };
}
describe("15.5 academic enforcement", () => {
  it("AC-ROLE-05: every SGPA action denies HQ (view-only) and other campuses, with no domain changes", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      const context = {
        campusId: f.campuses.G.id,
        batchId: f.batches.G1.id,
        sessionId: f.session.id,
        semesterNo: 1,
      };
      const upload = {
        campusId: f.campuses.G.id,
        options: { batchId: f.batches.G1.id, sessionId: f.session.id },
        fileName: "academic.csv",
        bytes: new TextEncoder().encode(
          `roll_no,semester_no,sgpa\n${f.fixtures.stuG1.viewer.student!.rollNo},1,9\n`,
        ),
      };
      const job = await uploadAcademicImportAction(upload, deps(db, f.fixtures.caG.viewer));
      const input = {
        context,
        rows: [
          {
            studentId: f.studentId,
            before: { sgpa: "8.75" },
            values: { sgpa: "9" },
          },
        ],
      };
      const attempts: Readonly<Record<string, (viewer: Viewer) => Promise<unknown>>> = {
        "academic.grid.save": (viewer) => saveAcademicGridAction(input, deps(db, viewer)),
        "import.academic.preview": (viewer) => uploadAcademicImportAction(upload, deps(db, viewer)),
        "import.academic.apply": (viewer) => confirmAcademicImportAction(job, deps(db, viewer)),
      };
      const protectedKeys = getRegisteredActions()
        .filter(
          (a) => a.audited && (a.module === "academics" || a.key.startsWith("import.academic.")),
        )
        .map((a) => a.key)
        .sort();
      expect(protectedKeys).toEqual(Object.keys(attempts).sort());
      const before = await snapshot(db);
      for (const id of ["sa", "caJ"] as const) {
        const viewer = f.fixtures[id].viewer;
        for (const [key, run] of Object.entries(attempts)) {
          await expect(run(viewer), `${key} as ${id}`).rejects.toMatchObject({
            status: id === "sa" ? 403 : (expect.any(Number) as number),
          });
          expect(await snapshot(db), `${key} changed data as ${id}`).toEqual(before);
        }
        if (id === "sa") {
          const scope = await scopeFor(viewer, "academics", "write", { db });
          await expect(
            applyAcademicChanges(scope, input, viewer.userId!, "grid", db),
          ).rejects.toMatchObject({ status: 403 });
        }
      }
      for (const id of ["caG", "presG"] as const) {
        const viewer = f.fixtures[id].viewer;
        const scope = await scopeFor(viewer, "imports", "write", { db });
        await expect(
          runDryRunImport(
            scope,
            STUDENT_IMPORT_CONTRACT,
            {
              campusId: f.campuses.G.id,
              actorUserId: viewer.userId!,
              fileName: "roster.csv",
              bytes: `roll_no,semester_no,sgpa\n${f.fixtures.stuG1.viewer.student!.rollNo},1,9\n`,
            },
            db,
          ),
        ).rejects.toMatchObject({ status: 422 });
        expect(await snapshot(db)).toEqual(before);
      }
      expect(
        await db
          .select()
          .from(schema.auditLog)
          .where(eq(schema.auditLog.action, "academic.semester.sgpa")),
      ).toHaveLength(0);
    }));
  it("AC-ROLE-06: self, the campus manager and HQ see SGPA; peers and other campuses are denied", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      const read = async (id: keyof typeof f.fixtures, studentId = f.studentId) =>
        getAcademicRecord(
          await scopeFor(f.fixtures[id].viewer, "academics", "read", { db }),
          studentId,
          db,
        );
      const own = await read("stuG1");
      expect(own).toEqual({ semesters: [{ semesterNo: 1, sgpa: "8.75", publishedOn: null }] });
      expect(await read("sa")).toEqual(own);
      expect(await read("caG")).toEqual(own);
      expect(await read("presG")).toEqual(own);
      await expect(read("stuG2")).rejects.toMatchObject({ status: 404 });
      await expect(read("caJ")).rejects.toMatchObject({ status: 404 });
      await expect(read("anon")).rejects.toMatchObject({ status: 401 });
      expect(
        project({ sgpa: "8.25", unregistered: "private" }, "semester_result", "anonymous"),
      ).toEqual({});
    }));
});
