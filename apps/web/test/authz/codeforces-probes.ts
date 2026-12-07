import { schema } from "@campus-msot/core/authz/testing";

import { probeDeps, type Probe } from "./hq-probes";

import { resyncOwnCodeforcesAction, resyncStudentCodeforcesAction } from "@/lib/codeforces-actions";

let sequence = 0;
export const CODEFORCES_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "codeforces.resync_own": async (ctx) => {
    const studentId = ctx.viewer.student?.id;
    if (studentId)
      await ctx.tx
        .insert(schema.externalAccount)
        .values({
          studentId,
          platform: "codeforces",
          handle: `demo_cf_${++sequence}`,
          handleNormalized: `demo_cf_${sequence}`,
          profileUrl: `https://codeforces.com/profile/demo_cf_${sequence}`,
          active: true,
        })
        .onConflictDoNothing();
    return resyncOwnCodeforcesAction({}, probeDeps(ctx));
  },
  "codeforces.resync_student": async (ctx) => {
    const campusId = ctx.viewer.grants.find((g) => g.role === "campus_admin")?.campusId;
    const studentId =
      campusId === ctx.fixtures.campuses.J.id
        ? ctx.fixtures.fixtures.stuJ1.studentId!
        : ctx.fixtures.fixtures.stuG2.studentId!;
    await ctx.tx
      .insert(schema.externalAccount)
      .values({
        studentId,
        platform: "codeforces",
        handle: `demo_cf_${++sequence}`,
        handleNormalized: `demo_cf_${sequence}`,
        profileUrl: `https://codeforces.com/profile/demo_cf_${sequence}`,
        active: true,
      })
      .onConflictDoNothing();
    return resyncStudentCodeforcesAction({ studentId }, probeDeps(ctx));
  },
};
