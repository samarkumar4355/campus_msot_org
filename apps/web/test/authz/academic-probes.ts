import { randomUUID } from "node:crypto";

import { academicHistoryAction, saveAcademicGridAction } from "@campus-msot/core/academics";
import { schema } from "@campus-msot/core/authz/testing";
import { confirmAcademicImportAction, uploadAcademicImportAction } from "@campus-msot/core/imports";

import { probeDeps, type Probe } from "./hq-probes";

async function uploadInput(ctx: Parameters<Probe>[0]) {
  const [session] = await ctx.tx
    .insert(schema.academicSession)
    .values({
      label: `IMPORT PROBE ${randomUUID()}`,
      startsOn: "2026-01-01",
      endsOn: "2026-12-31",
    })
    .returning();
  if (!session) throw new Error("Missing session");
  // Own student: earlier matrix probes commit their savepoints and may move,
  // deactivate or archive the shared stuG1 / G1 fixtures.
  const rollNo = `SGPA-PROBE-${randomUUID().slice(0, 8)}`;
  const [probeStudent] = await ctx.tx
    .insert(schema.student)
    .values({
      campusId: ctx.fixtures.campuses.G.id,
      rollNo,
      fullName: "DEMO SGPA Probe",
      officialEmail: `${rollNo.toLowerCase()}@students.example.test`,
      status: "active",
    })
    .returning();
  if (!probeStudent) throw new Error("Missing probe student");
  const [probeProgram] = await ctx.tx
    .insert(schema.program)
    .values({ code: rollNo, name: "DEMO SGPA probe program", durationYears: 4 })
    .returning();
  if (!probeProgram) throw new Error("Missing probe program");
  const [probeBatch] = await ctx.tx
    .insert(schema.batch)
    .values({
      campusId: ctx.fixtures.campuses.G.id,
      programId: probeProgram.id,
      label: `SGPA probe ${rollNo}`,
      startYear: 2026,
      endYear: 2030,
    })
    .returning();
  if (!probeBatch) throw new Error("Missing probe batch");
  await ctx.tx.insert(schema.enrolment).values({
    studentId: probeStudent.id,
    batchId: probeBatch.id,
    startsOn: "2026-01-01",
    reason: "admission",
    isActive: true,
  });
  return {
    campusId: ctx.fixtures.campuses.G.id,
    options: { batchId: probeBatch.id, sessionId: session.id },
    fileName: "sgpa.csv",
    bytes: new TextEncoder().encode(`roll_no,semester_no,sgpa\n${rollNo},1,8\n`),
  };
}
export const ACADEMIC_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "import.academic.preview": async (ctx) =>
    uploadAcademicImportAction(await uploadInput(ctx), probeDeps(ctx)),
  "import.academic.apply": async (ctx) => {
    const job = await uploadAcademicImportAction(
      await uploadInput(ctx),
      probeDeps({ ...ctx, viewer: ctx.fixtures.fixtures.sa.viewer }),
    );
    return confirmAcademicImportAction(job, probeDeps(ctx));
  },
  "academic.grid.save": async (ctx) => {
    const [session] = await ctx.tx
      .insert(schema.academicSession)
      .values({
        label: `ACADEMIC PROBE ${randomUUID()}`,
        startsOn: "2026-01-01",
        endsOn: "2026-12-31",
      })
      .returning();
    if (!session) throw new Error("Session missing");
    const before = { sgpa: "" };
    return saveAcademicGridAction(
      {
        context: {
          campusId: ctx.fixtures.campuses.G.id,
          batchId: ctx.fixtures.batches.G1.id,
          sessionId: session.id,
          semesterNo: 1,
        },
        rows: [
          {
            studentId: ctx.fixtures.fixtures.stuG1.studentId,
            before,
            values: { sgpa: "8" },
          },
        ],
      },
      probeDeps(ctx),
    );
  },
  "academic.history": (ctx) =>
    academicHistoryAction({ studentId: ctx.fixtures.fixtures.stuG1.studentId }, probeDeps(ctx)),
};
