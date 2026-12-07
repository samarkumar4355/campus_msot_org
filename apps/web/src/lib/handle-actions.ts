"use server";

// Platform handles (Prompt 10.2; plan.md §11.2, §4.3 "Platform handles", §14.3).
// - Students link/change/unlink their own handles (`handle.link`, `handle.unlink`); the student is
//   always the server-side viewer's own record. A taken handle is refused and raises an
//   admin-visible conflict flag.
// - Campus admins (own campus) and HQ correct a student's handle (`student.handle_correct`,
//   audited as `student.update`) and resolve conflict flags (`handle.conflict_resolve`).
import { z } from "zod";

import {
  can,
  ForbiddenError,
  UnauthenticatedError,
  type ActionHandlerArgs,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "@campus-msot/core/authz";
import {
  correctStudentHandle,
  resolveHandleConflict,
  RuleViolationError,
  setOwnHandle,
  unlinkOwnHandle,
  type HandleChangeResult,
  type HandleConflictResult,
} from "@campus-msot/core/dal";
import { PROFILE_HANDLE_PLATFORMS } from "@campus-msot/core/profiles";

import type { FormState } from "@/lib/form-state";

import { webAction } from "@/lib/action";
import { optionalText } from "@/lib/form-schemas";
import { submitForm } from "@/lib/hq-form";

interface HandlePolicyContext {
  readonly scope: Scope;
  readonly actorUserId: string;
}

const platformSchema = z.enum(PROFILE_HANDLE_PLATFORMS, { error: "Choose a platform." });
const zoneSchema = z.enum(["admin", "hq"]).optional();

function requireDecision(viewer: Viewer, action: "handles:correct" | "handles:update_own"): void {
  const decision = can(viewer, action, {});
  if (!decision.allowed) {
    if (decision.reason === "unauthenticated") throw new UnauthenticatedError();
    throw new ForbiddenError(decision.message, decision.reason);
  }
}

async function ownHandlePolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
): Promise<HandlePolicyContext> {
  requireDecision(viewer, "handles:update_own");
  if (!viewer.authenticated) throw new UnauthenticatedError();
  // The `profile` write scope is the viewer's own student record (also for a President/VP).
  const scope = await ctx.scopeFor("profile", "write");
  return { scope, actorUserId: viewer.userId };
}

async function correctionPolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
): Promise<HandlePolicyContext> {
  requireDecision(viewer, "handles:correct");
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const scope = await ctx.scopeFor("students", "write");
  return { scope, actorUserId: viewer.userId };
}

// ── Student: link / change / unlink own handle ─────────────────────────────────────────────────

const linkOwnHandleSchema = z.object({
  platform: platformSchema,
  input: z
    .string({ error: "Enter a username or profile link." })
    .trim()
    .min(1, "Enter a username or profile link.")
    .max(300, "That is too long for a username or link."),
});

type OwnHandleActionResult = HandleChangeResult | Omit<HandleConflictResult, "holder">;

export const linkOwnHandleAction = webAction<
  typeof linkOwnHandleSchema,
  HandlePolicyContext,
  OwnHandleActionResult
>(
  {
    key: "handle.link",
    module: "handles",
    policy: (viewer: Viewer, _input: unknown, ctx: PolicyEvalContext) =>
      ownHandlePolicy(viewer, ctx),
    audit: {
      action: "handle.link",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      before: ({ result }) => (result.status === "conflict" ? null : result.before),
      after: ({ result }) => (result.status === "conflict" ? result.attempted : result.after),
      meta: ({ result }) => ({
        platform: result.platform,
        status: result.status,
        ...(result.status === "conflict" ? { conflictId: result.conflictId } : {}),
      }),
    },
  },
  linkOwnHandleSchema,
  async ({
    input,
    tx,
    policy,
  }: ActionHandlerArgs<
    z.output<typeof linkOwnHandleSchema>,
    HandlePolicyContext
  >): Promise<OwnHandleActionResult> => {
    const result = await setOwnHandle(policy.scope, tx, input);
    if (result.status !== "conflict") return result;
    return {
      status: result.status,
      studentId: result.studentId,
      campusId: result.campusId,
      platform: result.platform,
      attempted: result.attempted,
      conflictId: result.conflictId,
    };
  },
);

const unlinkOwnHandleSchema = z.object({ platform: platformSchema });

export const unlinkOwnHandleAction = webAction(
  {
    key: "handle.unlink",
    module: "handles",
    policy: (viewer: Viewer, _input: unknown, ctx: PolicyEvalContext) =>
      ownHandlePolicy(viewer, ctx),
    audit: {
      action: "handle.unlink",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      before: ({ result }) => result.before,
      after: ({ result }) => result.after,
      meta: ({ result }) => ({ platform: result.platform, status: result.status }),
    },
  },
  unlinkOwnHandleSchema,
  ({
    input,
    tx,
    policy,
  }: ActionHandlerArgs<z.output<typeof unlinkOwnHandleSchema>, HandlePolicyContext>) =>
    unlinkOwnHandle(policy.scope, tx, input),
);

// ── Campus admin / HQ: correct a student's handle ──────────────────────────────────────────────

const correctHandleSchema = z.object({
  studentId: z.uuid("Missing student id."),
  platform: platformSchema,
  intent: z.enum(["save", "clear"]).default("save"),
  value: optionalText(300),
  zone: zoneSchema,
});

export const correctStudentHandleAction = webAction(
  {
    key: "student.handle_correct",
    module: "handles",
    policy: (viewer: Viewer, _input: unknown, ctx: PolicyEvalContext) =>
      correctionPolicy(viewer, ctx),
    // plan.md §14.3: a handle correction is a student record update.
    audit: {
      action: "student.update",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      before: ({ result }) => ({ handles: { [result.platform]: result.before } }),
      after: ({ result }) => ({ handles: { [result.platform]: result.after } }),
      meta: ({ result }) => ({
        source: "handle_correction",
        platform: result.platform,
        status: result.status,
      }),
    },
  },
  correctHandleSchema,
  ({
    input,
    tx,
    policy,
  }: ActionHandlerArgs<z.output<typeof correctHandleSchema>, HandlePolicyContext>) => {
    if (input.intent === "save" && !input.value) {
      throw new RuleViolationError(
        "Enter a username or profile link, or choose Remove.",
        "value",
        "handle_required",
      );
    }
    return correctStudentHandle(policy.scope, tx, {
      studentId: input.studentId,
      platform: input.platform,
      value: input.intent === "clear" ? null : (input.value ?? null),
    });
  },
);

function studentBasePath(zone: "admin" | "hq" | undefined): string {
  return zone === "hq" ? "/hq/students" : "/admin/students";
}

export async function correctStudentHandleFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const zone = formData.get("zone") === "hq" ? "hq" : "admin";
  const rawStudentId = formData.get("studentId");
  const studentId = typeof rawStudentId === "string" ? rawStudentId : "";
  return submitForm(correctHandleSchema, formData, (data) => correctStudentHandleAction(data), {
    successPath: (result) =>
      `${studentBasePath(zone)}/${result.studentId}?saved=${result.status === "unchanged" ? "handle_unchanged" : "handle_updated"}`,
    reauthNext: studentId ? `${studentBasePath(zone)}/${studentId}` : studentBasePath(zone),
  });
}

// ── Campus admin / HQ: resolve a conflict flag ─────────────────────────────────────────────────

const resolveConflictSchema = z.object({
  conflictId: z.uuid("Missing conflict id."),
  studentId: z.uuid("Missing student id."),
  note: optionalText(500),
  zone: zoneSchema,
});

export const resolveHandleConflictAction = webAction(
  {
    key: "handle.conflict_resolve",
    module: "handles",
    policy: (viewer: Viewer, _input: unknown, ctx: PolicyEvalContext) =>
      correctionPolicy(viewer, ctx),
    audit: {
      action: "handle.conflict_resolve",
      entityType: "handle_conflict",
      entityId: ({ result }) => result.id,
      campusId: ({ result }) => result.claimantCampusId,
      after: ({ result }) => ({ resolvedAt: result.resolvedAt, note: result.note }),
      meta: ({ result }) => ({
        platform: result.platform,
        claimantStudentId: result.claimantStudentId,
      }),
    },
  },
  resolveConflictSchema,
  ({
    input,
    tx,
    policy,
  }: ActionHandlerArgs<z.output<typeof resolveConflictSchema>, HandlePolicyContext>) =>
    resolveHandleConflict(policy.scope, tx, {
      conflictId: input.conflictId,
      actorUserId: policy.actorUserId,
      note: input.note ?? null,
    }),
);

export async function resolveHandleConflictFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const zone = formData.get("zone") === "hq" ? "hq" : "admin";
  const rawStudentId = formData.get("studentId");
  const studentId = typeof rawStudentId === "string" ? rawStudentId : "";
  return submitForm(resolveConflictSchema, formData, (data) => resolveHandleConflictAction(data), {
    successPath: () => `${studentBasePath(zone)}/${studentId}?saved=conflict_resolved`,
    reauthNext: studentId ? `${studentBasePath(zone)}/${studentId}` : studentBasePath(zone),
  });
}
