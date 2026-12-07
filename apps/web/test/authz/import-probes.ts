/**
 * Executable AUTHZ probes for the Phase 9 student CSV import Server Actions. Each probe prepares
 * its own data inside the probe savepoint (current session, year map, allowed domain, a job on the
 * viewer's campus) and then calls the real action as the fixture viewer, so policy, Scope, DAL and
 * audit run exactly as deployed. Cross-campus job ids (→ 404) are covered by a dedicated test.
 */
import { eq } from "drizzle-orm";

import { schema, type AuthzFixtureSet } from "@campus-msot/core/authz/testing";

import { probeDeps, type Probe, type ProbeContext, type Tx } from "./hq-probes";

import {
  confirmStudentImportAction,
  sendStudentImportActivationsAction,
  uploadStudentImportAction,
} from "@/lib/import-actions";

let seq = 0;
const next = () => ++seq;

export const IMPORT_PROBE_DOMAIN = "msot.example.edu";

/** The viewer's own campus for campus admins (J for caJ), campus G for everyone else. */
export function importTargetForViewer(ctx: ProbeContext) {
  const grant = ctx.viewer.authenticated
    ? ctx.viewer.grants.find((g) => g.role === "campus_admin")
    : undefined;
  return grant?.campusId === ctx.fixtures.campuses.J.id
    ? { campus: ctx.fixtures.campuses.J, batch: ctx.fixtures.batches.J1 }
    : { campus: ctx.fixtures.campuses.G, batch: ctx.fixtures.batches.G1 };
}

/** Make a fresh current session mapping batches G1 and J1 to year 1, and allow the probe domain. */
export async function prepareImportWorld(tx: Tx, fixtures: AuthzFixtureSet) {
  await tx
    .update(schema.academicSession)
    .set({ isCurrent: false })
    .where(eq(schema.academicSession.isCurrent, true));
  const n = next();
  const [session] = await tx
    .insert(schema.academicSession)
    .values({
      label: `2390-${String(n).padStart(2, "0")}-prb`,
      startsOn: "2390-07-01",
      endsOn: "2391-06-30",
      isCurrent: true,
    })
    .returning();
  await tx.insert(schema.batchSessionYear).values([
    { batchId: fixtures.batches.G1.id, sessionId: session!.id, yearOfStudy: 1 },
    { batchId: fixtures.batches.J1.id, sessionId: session!.id, yearOfStudy: 1 },
  ]);
  await tx
    .insert(schema.allowedEmailDomain)
    .values({ domain: IMPORT_PROBE_DOMAIN, kind: "student", active: true })
    .onConflictDoNothing();
}

/** Insert an import job directly (bypassing the viewer) on `campusId`. */
export async function insertProbeImportJob(
  tx: Tx,
  fixtures: AuthzFixtureSet,
  campusId: string,
  status: "validated" | "applied",
) {
  const now = new Date();
  const [job] = await tx
    .insert(schema.importJob)
    .values({
      kind: "students",
      campusId,
      createdBy: fixtures.fixtures.sa.userId!,
      fileName: `probe-${next()}.csv`,
      fileSha256: "0".repeat(64),
      status,
      summary: {
        totalRows: 0,
        createCount: 0,
        updateCount: 0,
        unchangedCount: 0,
        rejectCount: 0,
        headers: [],
      },
      expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      retainUntil: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
    })
    .returning();
  return job!;
}

export const IMPORT_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "import.dry_run": async (ctx) => {
    await prepareImportWorld(ctx.tx, ctx.fixtures);
    const target = importTargetForViewer(ctx);
    const n = next();
    const isHq =
      ctx.viewer.authenticated && ctx.viewer.grants.some((g) => g.role === "super_admin");
    return uploadStudentImportAction(
      {
        fileName: "probe.csv",
        bytes: new TextEncoder().encode(
          `roll_no,name,email,year\nPRB-IMP-${n},DEMO Probe ${n},probe-imp-${n}@${IMPORT_PROBE_DOMAIN},1\n`,
        ),
        ...(isHq ? { campusId: target.campus.id } : {}),
      },
      probeDeps(ctx),
    );
  },
  "import.apply": async (ctx) => {
    await prepareImportWorld(ctx.tx, ctx.fixtures);
    const job = await insertProbeImportJob(
      ctx.tx,
      ctx.fixtures,
      importTargetForViewer(ctx).campus.id,
      "validated",
    );
    return confirmStudentImportAction({ jobId: job.id }, probeDeps(ctx));
  },
  "import.activation_send": async (ctx) => {
    const target = importTargetForViewer(ctx);
    const job = await insertProbeImportJob(ctx.tx, ctx.fixtures, target.campus.id, "applied");
    const n = next();
    const [stu] = await ctx.tx
      .insert(schema.student)
      .values({
        campusId: target.campus.id,
        rollNo: `PRB-ACT-${n}`,
        fullName: `DEMO Probe Activation ${n}`,
        officialEmail: `probe-act-${n}@${IMPORT_PROBE_DOMAIN}`,
        status: "invited",
      })
      .returning();
    await ctx.tx.insert(schema.importJobRow).values({
      jobId: job.id,
      rowNo: 1,
      action: "create",
      targetStudentId: stu!.id,
    });
    return sendStudentImportActivationsAction({ jobId: job.id }, probeDeps(ctx));
  },
};
