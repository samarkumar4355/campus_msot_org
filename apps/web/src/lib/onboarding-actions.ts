"use server";

// Onboarding wizard Server Actions (Prompt 10.3; plan.md §6.3). The student is always the
// server-side viewer's own record (the `profile` write scope); these actions are allowed while the
// profile is incomplete. Each step is validated and normalised on the server.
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
  finishOnboarding,
  HANDLE_CONFLICT_MESSAGE,
  saveOnboardingOptional,
  saveOnboardingRequired,
  type OnboardingSaveResult,
} from "@campus-msot/core/dal";
import { enqueueFirstCodeforcesSync } from "@campus-msot/core/sync";

import type { FieldErrors, FormState } from "@/lib/form-state";

import { webAction } from "@/lib/action";
import { checkbox, optionalText } from "@/lib/form-schemas";
import { submitForm } from "@/lib/hq-form";

const ONBOARDING_PATH = "/app/onboarding";

interface OwnProfilePolicy {
  readonly scope: Scope;
}

async function ownProfilePolicy(viewer: Viewer, ctx: PolicyEvalContext): Promise<OwnProfilePolicy> {
  const decision = can(viewer, "profile:update_own", {});
  if (!decision.allowed) {
    if (decision.reason === "unauthenticated") throw new UnauthenticatedError();
    throw new ForbiddenError(decision.message, decision.reason);
  }
  return { scope: await ctx.scopeFor("profile", "write") };
}

const saveAudit = (step: 1 | 2) => ({
  action: "profile.update",
  entityType: "student",
  entityId: ({ result }: { result: OnboardingSaveResult }) => result.studentId,
  campusId: ({ result }: { result: OnboardingSaveResult }) => result.campusId,
  meta: ({ result }: { result: OnboardingSaveResult }) => ({
    source: "onboarding",
    step,
    status: result.status,
    ...(result.status === "saved" ? { changed: result.changed } : { conflicts: result.conflicts }),
  }),
});

function conflictError(result: OnboardingSaveResult) {
  if (result.status !== "conflict") return null;
  const fieldErrors: FieldErrors = {};
  for (const platform of result.conflicts) fieldErrors[platform] = [HANDLE_CONFLICT_MESSAGE];
  return { message: HANDLE_CONFLICT_MESSAGE, fieldErrors };
}

// ── Step 1: required links ─────────────────────────────────────────────────────────────────────

const requiredText = (label: string) =>
  z
    .string({ error: `${label} is required.` })
    .trim()
    .min(1, `${label} is required.`)
    .max(2048, `${label} is too long.`);

const requiredSchema = z.object({
  github: requiredText("GitHub"),
  linkedin: requiredText("LinkedIn"),
  resumeUrl: requiredText("Resume URL"),
  leetcode: requiredText("LeetCode"),
});

export const saveOnboardingRequiredAction = webAction<
  typeof requiredSchema,
  OwnProfilePolicy,
  OnboardingSaveResult
>(
  {
    key: "onboarding.save_required",
    module: "profile",
    policy: (viewer: Viewer, _input: unknown, ctx: PolicyEvalContext) =>
      ownProfilePolicy(viewer, ctx),
    audit: saveAudit(1),
  },
  requiredSchema,
  ({ input, tx, policy }: ActionHandlerArgs<z.output<typeof requiredSchema>, OwnProfilePolicy>) =>
    saveOnboardingRequired(policy.scope, tx, input),
);

export async function saveOnboardingRequiredFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm<typeof requiredSchema, OnboardingSaveResult>(
    requiredSchema,
    formData,
    (data) => saveOnboardingRequiredAction(data),
    {
      successPath: (result) =>
        `${ONBOARDING_PATH}?step=2${result.status === "saved" && result.resumeWarning ? "&resume=warn" : ""}`,
      resultError: conflictError,
    },
  );
}

// ── Step 2: optional details (skippable) ───────────────────────────────────────────────────────

const optionalSchema = z.object({
  codeforces: optionalText(300),
  codechef: optionalText(300),
  gfg: optionalText(300),
  hackerrank: optionalText(300),
  portfolioUrl: optionalText(2048),
  bio: optionalText(2000),
  skills: optionalText(4000),
  track: optionalText(200),
  phone: optionalText(32),
});

export const saveOnboardingOptionalAction = webAction<
  typeof optionalSchema,
  OwnProfilePolicy,
  OnboardingSaveResult
>(
  {
    key: "onboarding.save_optional",
    module: "profile",
    policy: (viewer: Viewer, _input: unknown, ctx: PolicyEvalContext) =>
      ownProfilePolicy(viewer, ctx),
    audit: saveAudit(2),
  },
  optionalSchema,
  ({ input, tx, policy }: ActionHandlerArgs<z.output<typeof optionalSchema>, OwnProfilePolicy>) =>
    saveOnboardingOptional(policy.scope, tx, input),
);

export async function saveOnboardingOptionalFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm<typeof optionalSchema, OnboardingSaveResult>(
    optionalSchema,
    formData,
    (data) => saveOnboardingOptionalAction(data),
    {
      successPath: () => `${ONBOARDING_PATH}?step=3`,
      resultError: conflictError,
    },
  );
}

// ── Step 3: sharing opt-in and finish ──────────────────────────────────────────────────────────

const finishSchema = z.object({ shareResumeWithMembers: checkbox.optional() });

export const finishOnboardingAction = webAction(
  {
    key: "onboarding.finish",
    module: "profile",
    policy: (viewer: Viewer, _input: unknown, ctx: PolicyEvalContext) =>
      ownProfilePolicy(viewer, ctx),
    audit: {
      action: "profile.complete",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      after: ({ result }) => ({
        profileCompletedAt: result.completedAt,
        shareResumeWithMembers: result.shareResumeWithMembers,
      }),
      meta: ({ result }) => ({ firstCompletion: result.firstCompletion }),
    },
  },
  finishSchema,
  ({ input, tx, policy }: ActionHandlerArgs<z.output<typeof finishSchema>, OwnProfilePolicy>) =>
    finishOnboarding(
      policy.scope,
      tx,
      {
        shareResumeWithMembers: input.shareResumeWithMembers === true,
      },
      { enqueueFirstSync: (event) => enqueueFirstCodeforcesSync(tx, event.studentId) },
    ),
);

export async function finishOnboardingFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(finishSchema, formData, (data) => finishOnboardingAction(data), {
    successPath: () => "/app?welcome=1",
  });
}
