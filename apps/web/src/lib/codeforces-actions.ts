"use server";

import { z } from "zod";

import { can, ForbiddenError, UnauthenticatedError, type Scope } from "@campus-msot/core/authz";
import { requestCodeforcesResync } from "@campus-msot/core/sync";

import type { FormState } from "@/lib/form-state";

import { webAction } from "@/lib/action";
import { submitForm } from "@/lib/hq-form";

const ownSchema = z.object({});
const adminSchema = z.object({
  studentId: z.uuid(),
  zone: z.enum(["admin", "hq"]).default("admin"),
});
interface ResyncPolicy {
  readonly scope: Scope;
  readonly actorUserId: string;
}
type ResyncResult = Awaited<ReturnType<typeof requestCodeforcesResync>>;

export const resyncOwnCodeforcesAction = webAction<typeof ownSchema, ResyncPolicy, ResyncResult>(
  {
    key: "codeforces.resync_own",
    module: "profile",
    policy: async (viewer, _input, ctx) => {
      if (!viewer.authenticated) throw new UnauthenticatedError();
      const decision = can(viewer, "handles:update_own");
      if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
      return { scope: await ctx.scopeFor("profile", "write"), actorUserId: viewer.userId };
    },
    audit: {
      action: "codeforces.resync",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      meta: ({ result }) => ({ queued: result.queued, source: "self" }),
    },
  },
  ownSchema,
  ({ policy, tx }) =>
    requestCodeforcesResync(policy.scope, tx, {
      studentId: policy.scope.ownStudentId!,
      actorUserId: policy.actorUserId,
    }),
);

export const resyncStudentCodeforcesAction = webAction<
  typeof adminSchema,
  ResyncPolicy,
  ResyncResult
>(
  {
    key: "codeforces.resync_student",
    module: "students",
    policy: async (viewer, _input, ctx) => {
      if (!viewer.authenticated) throw new UnauthenticatedError();
      const decision = can(viewer, "handles:correct");
      if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
      return { scope: await ctx.scopeFor("students", "write"), actorUserId: viewer.userId };
    },
    audit: {
      action: "codeforces.resync",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      meta: ({ result }) => ({ queued: result.queued, source: "admin" }),
    },
  },
  adminSchema,
  ({ policy, input, tx }) =>
    requestCodeforcesResync(policy.scope, tx, {
      studentId: input.studentId,
      actorUserId: policy.actorUserId,
    }),
);

export async function resyncOwnCodeforcesFormAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(ownSchema, formData, (data) => resyncOwnCodeforcesAction(data), {
    successPath: () => "/app/me/profile?resync=1",
  });
}
export async function resyncStudentCodeforcesFormAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(adminSchema, formData, (data) => resyncStudentCodeforcesAction(data), {
    successPath: (result) =>
      `/${formData.get("zone") === "hq" ? "hq" : "admin"}/students/${result.studentId}?saved=codeforces_resync`,
  });
}
