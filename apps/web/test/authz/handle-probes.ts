/**
 * Executable AUTHZ probes for the Phase 10.2 handle Server Actions. Each probe calls the real
 * action as the fixture viewer (policy, Scope, DAL and audit run as deployed). Targets are on the
 * viewer's own campus; the cross-campus 404 is covered by a dedicated matrix test.
 */
import { schema } from "@campus-msot/core/authz/testing";

import { probeDeps, type Probe, type ProbeContext } from "./hq-probes";

import {
  correctStudentHandleAction,
  linkOwnHandleAction,
  resolveHandleConflictAction,
  unlinkOwnHandleAction,
} from "@/lib/handle-actions";

let seq = 0;
const next = () => ++seq;

/** A student on the viewer's campus (J for caJ, G otherwise) and another student to clash with. */
function handleTargets(ctx: ProbeContext) {
  const grant = ctx.viewer.authenticated
    ? ctx.viewer.grants.find((g) => g.role === "campus_admin")
    : undefined;
  const f = ctx.fixtures.fixtures;
  return grant?.campusId === ctx.fixtures.campuses.J.id
    ? {
        campusId: ctx.fixtures.campuses.J.id,
        studentId: f.stuJ1.studentId!,
        otherStudentId: f.stuG1.studentId!,
        otherCampusId: ctx.fixtures.campuses.G.id,
      }
    : {
        campusId: ctx.fixtures.campuses.G.id,
        studentId: f.stuG2.studentId!,
        otherStudentId: f.stuG1.studentId!,
        otherCampusId: ctx.fixtures.campuses.G.id,
      };
}

export const HANDLE_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "handle.link": (ctx) =>
    linkOwnHandleAction(
      { platform: "codeforces", input: `codeforces.com/profile/prb_cf_${next()}` },
      probeDeps(ctx),
    ),
  "handle.unlink": (ctx) => unlinkOwnHandleAction({ platform: "hackerrank" }, probeDeps(ctx)),
  "student.handle_correct": (ctx) =>
    correctStudentHandleAction(
      {
        studentId: handleTargets(ctx).studentId,
        platform: "codechef",
        intent: "save",
        value: `prb_cc_${next()}`,
      },
      probeDeps(ctx),
    ),
  "handle.conflict_resolve": async (ctx) => {
    const t = handleTargets(ctx);
    const [flag] = await ctx.tx
      .insert(schema.handleConflict)
      .values({
        claimantStudentId: t.studentId,
        claimantCampusId: t.campusId,
        holderStudentId: t.otherStudentId,
        holderCampusId: t.otherCampusId,
        platform: "leetcode",
        handleNormalized: `prb_flag_${next()}`,
        attemptedHandle: "prb_flag",
      })
      .returning();
    return resolveHandleConflictAction(
      { conflictId: flag!.id, studentId: t.studentId, note: "Probe" },
      probeDeps(ctx),
    );
  },
};
