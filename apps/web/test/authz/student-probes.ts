/**
 * Executable AUTHZ probes for Phase 8.3 student management Server Actions.
 * Each probe builds target rows in the matrix transaction/savepoint so it tests the real
 * deployed policy, scope, DAL, and audit path per fixture actor.
 */
import { schema } from "@campus-msot/core/authz/testing";

import { probeDeps, type Probe, type Tx } from "./hq-probes";

import {
  createStudentAction,
  deactivateStudentAction,
  reactivateStudentAction,
  resendStudentActivationAction,
  transferStudentAction,
  updateStudentAction,
} from "@/lib/student-actions";

let studentSeq = 0;
const nextTag = () => ++studentSeq;

function targetCampusForViewer(ctx: Parameters<Probe>[0]) {
  const caGrant = ctx.viewer.authenticated
    ? ctx.viewer.grants.find((g) => g.role === "campus_admin")
    : undefined;
  if (caGrant?.campusId === ctx.fixtures.campuses.J.id) {
    return {
      campus: ctx.fixtures.campuses.J,
      batch: ctx.fixtures.batches.J1,
      section: ctx.fixtures.sections.J1A,
      studentId: ctx.fixtures.fixtures.stuJ1.studentId!,
    };
  }
  return {
    campus: ctx.fixtures.campuses.G,
    batch: ctx.fixtures.batches.G1,
    section: ctx.fixtures.sections.G1A,
    studentId: ctx.fixtures.fixtures.stuG2.studentId!,
  };
}

async function ensureStudentDomain(tx: Tx): Promise<void> {
  await tx
    .insert(schema.allowedEmailDomain)
    .values({
      domain: "msot.example.edu",
      kind: "student",
      active: true,
    })
    .onConflictDoNothing();
}

async function makeProbeStudent(
  tx: Tx,
  options: {
    readonly campusId: string;
    readonly batchId: string;
    readonly sectionId: string;
    readonly status: "invited" | "inactive" | "active";
  },
) {
  const n = nextTag();
  const [created] = await tx
    .insert(schema.student)
    .values({
      campusId: options.campusId,
      rollNo: `PRB-${n}`,
      fullName: `Probe Student ${n}`,
      officialEmail: `probe-student-${n}@msot.example.edu`,
      status: options.status,
    })
    .returning();
  const row = created!;
  await tx.insert(schema.studentProfile).values({ studentId: row.id });
  await tx.insert(schema.enrolment).values({
    studentId: row.id,
    batchId: options.batchId,
    sectionId: options.sectionId,
    startsOn: "2026-07-01",
    isActive: true,
    reason: "admission",
  });
  return row;
}

export const STUDENT_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "student.create": async (ctx) => {
    await ensureStudentDomain(ctx.tx);
    const target = targetCampusForViewer(ctx);
    const n = nextTag();
    return createStudentAction(
      {
        campusId: target.campus.id,
        rollNo: `PROBE-${n}`,
        fullName: `Probe Student ${n}`,
        officialEmail: `probe-create-${n}@msot.example.edu`,
        batchId: target.batch.id,
        sectionId: target.section.id,
        phone: null,
        track: "Full-stack",
        zone: "admin",
      },
      probeDeps(ctx),
    );
  },
  "student.update": async (ctx) => {
    await ensureStudentDomain(ctx.tx);
    const target = targetCampusForViewer(ctx);
    const activeStudent = await makeProbeStudent(ctx.tx, {
      campusId: target.campus.id,
      batchId: target.batch.id,
      sectionId: target.section.id,
      status: "active",
    });
    const n = nextTag();
    return updateStudentAction(
      {
        studentId: activeStudent.id,
        rollNo: `UPD-${n}`,
        fullName: `Updated Probe ${n}`,
        officialEmail: `probe-upd-${n}@msot.example.edu`,
        batchId: target.batch.id,
        sectionId: target.section.id,
        track: "Systems",
        zone: "admin",
      },
      probeDeps(ctx),
    );
  },
  "student.deactivate": async (ctx) => {
    const target = targetCampusForViewer(ctx);
    const activeStudent = await makeProbeStudent(ctx.tx, {
      campusId: target.campus.id,
      batchId: target.batch.id,
      sectionId: target.section.id,
      status: "active",
    });
    return deactivateStudentAction(
      {
        studentId: activeStudent.id,
        reason: "Matrix probe deactivation",
        zone: "admin",
      },
      probeDeps(ctx),
    );
  },
  "student.reactivate": async (ctx) => {
    const target = targetCampusForViewer(ctx);
    const inactiveStudent = await makeProbeStudent(ctx.tx, {
      campusId: target.campus.id,
      batchId: target.batch.id,
      sectionId: target.section.id,
      status: "inactive",
    });
    return reactivateStudentAction(
      {
        studentId: inactiveStudent.id,
        reason: "Matrix probe reactivation",
        zone: "admin",
      },
      probeDeps(ctx),
    );
  },
  "student.resend_activation": async (ctx) => {
    await ensureStudentDomain(ctx.tx);
    const target = targetCampusForViewer(ctx);
    const invitedStudent = await makeProbeStudent(ctx.tx, {
      campusId: target.campus.id,
      batchId: target.batch.id,
      sectionId: target.section.id,
      status: "invited",
    });
    return resendStudentActivationAction(
      {
        studentId: invitedStudent.id,
        zone: "admin",
      },
      probeDeps(ctx),
    );
  },
  "student.transfer": async (ctx) => {
    const transferStudent = await makeProbeStudent(ctx.tx, {
      campusId: ctx.fixtures.campuses.G.id,
      batchId: ctx.fixtures.batches.G1.id,
      sectionId: ctx.fixtures.sections.G1A.id,
      status: "active",
    });
    return transferStudentAction(
      {
        studentId: transferStudent.id,
        targetCampusId: ctx.fixtures.campuses.J.id,
        targetBatchId: ctx.fixtures.batches.J1.id,
        targetSectionId: ctx.fixtures.sections.J1A.id,
        rollNo: `TRN-${nextTag()}`,
        reason: "Matrix probe transfer",
      },
      probeDeps(ctx),
    );
  },
};
