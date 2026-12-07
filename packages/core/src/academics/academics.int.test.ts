import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { expectPgError, withRollback } from "@campus-msot/db/test-harness";

import { scopeFor, type Viewer } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { queuedStudentRecomputes } from "../scoring/test-queue";
import {
  academicHistoryAction,
  getAcademicGrid,
  saveAcademicGridAction,
  type AcademicContext,
} from "./index";

const blank = { sgpa: "" };
const deps = (db: Executor, viewer: Viewer) => ({ db, getViewer: () => Promise.resolve(viewer) });
async function setup(db: Executor) {
  const world = await seedAuthzFixtures(db);
  const [session] = await db
    .insert(schema.academicSession)
    .values({ label: "ACADEMIC TEST", startsOn: "2026-01-01", endsOn: "2026-12-31" })
    .returning();
  if (!session) throw new Error("Missing session");
  const context: AcademicContext = {
    campusId: world.campuses.G.id,
    batchId: world.batches.G1.id,
    sessionId: session.id,
    semesterNo: 1,
  };
  return { ...world, context };
}
describe("SGPA transactional grid", () => {
  it("saves SGPA, audits every change, preserves zero and rejects stale saves", () =>
    withRollback(async (db) => {
      const { fixtures, context } = await setup(db);
      const manager = deps(db, fixtures.caG.viewer);
      const studentId = fixtures.stuG1.studentId!;
      const result = await saveAcademicGridAction(
        { context, rows: [{ studentId, before: blank, values: { sgpa: "0" } }] },
        manager,
      );
      expect(result.changedCells).toBe(1);
      expect(await queuedStudentRecomputes(db, studentId)).toBe(1);
      await saveAcademicGridAction(
        { context, rows: [{ studentId, before: { sgpa: "0" }, values: { sgpa: "9.25" } }] },
        manager,
      );
      const history = await academicHistoryAction({ studentId }, manager);
      expect(history.map((r) => r.after)).toEqual(
        expect.arrayContaining([{ value: "0" }, { value: "9.25" }]),
      );
      expect(
        history.every(
          (r) =>
            typeof r.meta === "object" &&
            r.meta !== null &&
            "source" in r.meta &&
            r.meta.source === "grid",
        ),
      ).toBe(true);
      await expect(
        saveAcademicGridAction(
          { context, rows: [{ studentId, before: blank, values: { sgpa: "9" } }] },
          manager,
        ),
      ).rejects.toMatchObject({ status: 422 });
      const scope = await scopeFor(fixtures.caG.viewer, "academics", "read", { db });
      expect(
        (await getAcademicGrid(scope, context, db)).find((r) => r.studentId === studentId)?.values
          .sgpa,
      ).toBe("9.25");
      expect(
        await db
          .select()
          .from(schema.semesterResult)
          .where(eq(schema.semesterResult.studentId, studentId)),
      ).toHaveLength(1);
    }));
  it("rolls back earlier rows and audits when a later student is outside the batch; invalid cell writes nothing", () =>
    withRollback(async (db) => {
      const { fixtures, context } = await setup(db);
      const manager = deps(db, fixtures.caG.viewer);
      const row = { studentId: fixtures.stuG1.studentId!, before: blank, values: { sgpa: "8" } };
      await expect(
        saveAcademicGridAction(
          { context, rows: [row, { ...row, studentId: fixtures.stuJ1.studentId! }] },
          manager,
        ),
      ).rejects.toMatchObject({ status: 404 });
      expect(await db.select().from(schema.semesterResult)).toHaveLength(0);
      expect(
        await db
          .select()
          .from(schema.auditLog)
          .where(eq(schema.auditLog.entityType, "academic_cell")),
      ).toHaveLength(0);
      await expect(
        saveAcademicGridAction(
          {
            context,
            rows: [row, { ...row, studentId: fixtures.stuG2.studentId!, values: { sgpa: "11" } }],
          },
          manager,
        ),
      ).rejects.toMatchObject({ status: 422 });
      expect(await db.select().from(schema.semesterResult)).toHaveLength(0);
    }));
  it("lets only the campus manager save (HQ is view-only), denies stale authentication, and leaves SGPA rows unchanged", () =>
    withRollback(async (db) => {
      const { fixtures, context } = await setup(db);
      const studentId = fixtures.stuG1.studentId!;
      const expected = { sa: 403, caJ: 404, stuG1: 403, stuG2: 403, anon: 401 } as const;
      for (const [id, status] of Object.entries(expected) as [keyof typeof expected, number][]) {
        await expect(
          saveAcademicGridAction(
            { context, rows: [{ studentId, before: blank, values: { sgpa: "8" } }] },
            deps(db, fixtures[id].viewer),
          ),
        ).rejects.toMatchObject({ status });
        if (id !== "sa")
          await expect(
            academicHistoryAction({ studentId }, deps(db, fixtures[id].viewer)),
          ).rejects.toMatchObject({ status });
      }
      // HQ still reads the history.
      await expect(
        academicHistoryAction({ studentId }, deps(db, fixtures.sa.viewer)),
      ).resolves.toEqual([]);
      const viewer = fixtures.caG.viewer;
      if (!viewer.authenticated) throw new Error("Missing campus manager viewer");
      await expect(
        saveAcademicGridAction(
          { context, rows: [{ studentId, before: blank, values: { sgpa: "8" } }] },
          deps(db, {
            ...viewer,
            session: { ...viewer.session, createdAt: new Date(0), reauthAt: null },
          }),
        ),
      ).rejects.toMatchObject({ name: "FreshAuthRequiredError" });
      expect(await db.select().from(schema.semesterResult)).toHaveLength(0);
    }));
  it("enforces database constraints independently of Zod", () =>
    withRollback(async (db) => {
      const { fixtures, context } = await setup(db);
      const common = {
        studentId: fixtures.stuG1.studentId!,
        updatedBy: fixtures.sa.userId!,
        sessionId: context.sessionId,
      };
      for (const values of [
        { semesterNo: 13, sgpa: "8" },
        { semesterNo: 1, sgpa: "10.5" },
        { semesterNo: 1, sgpa: "-1" },
      ])
        await expectPgError(
          db,
          (tx) => tx.insert(schema.semesterResult).values({ ...common, ...values }),
          {
            code: "23514",
          },
        );
      await db.insert(schema.semesterResult).values({ ...common, semesterNo: 1, sgpa: "8" });
      await expectPgError(
        db,
        (tx) => tx.insert(schema.semesterResult).values({ ...common, semesterNo: 1, sgpa: "9" }),
        { code: "23505" },
      );
      expect(
        await db
          .select()
          .from(schema.semesterResult)
          .where(
            and(
              eq(schema.semesterResult.studentId, common.studentId),
              eq(schema.semesterResult.sgpa, "8.00"),
            ),
          ),
      ).toHaveLength(1);
    }));
});
