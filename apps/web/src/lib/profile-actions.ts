"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import {
  can,
  ForbiddenError,
  UnauthenticatedError,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "@campus-msot/core/authz";
import {
  regenerateOwnProfileSlug,
  RuleViolationError,
  saveOwnProfile,
  type OnboardingSaveResult,
  type SlugRegenerateResult,
} from "@campus-msot/core/dal";
import { editProfileSchema } from "@campus-msot/core/profiles";

import type { FieldErrors, FormState } from "@/lib/form-state";

import { webAction } from "@/lib/action";
import { submitForm } from "@/lib/hq-form";

interface ProfilePolicy {
  readonly scope: Scope;
}

async function ownProfilePolicy(viewer: Viewer, ctx: PolicyEvalContext): Promise<ProfilePolicy> {
  const decision = can(viewer, "profile:update_own", {});
  if (!decision.allowed) {
    if (!viewer.authenticated) throw new UnauthenticatedError();
    throw new ForbiddenError(decision.message, decision.reason);
  }
  return { scope: await ctx.scopeFor("profile", "write") };
}

export const saveProfileAction = webAction<
  typeof editProfileSchema,
  ProfilePolicy,
  OnboardingSaveResult
>(
  {
    key: "profile.save",
    module: "profile",
    policy: (viewer: Viewer, _input: unknown, ctx: PolicyEvalContext) =>
      ownProfilePolicy(viewer, ctx),
    audit: {
      action: "profile.update",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      meta: ({ result }) => ({
        source: "edit_profile",
        status: result.status,
        ...(result.status === "saved"
          ? { changed: result.changed }
          : { conflicts: result.conflicts }),
      }),
    },
  },
  editProfileSchema,
  ({ input, tx, policy }) => saveOwnProfile(policy.scope, tx, input),
);

export async function saveProfileFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  // React's transport metadata is not a profile field. All user-supplied keys still reach strict validation.
  const fields = new FormData();
  for (const [key, value] of formData.entries())
    if (!key.startsWith("$ACTION_")) fields.append(key, value);
  return submitForm(editProfileSchema, fields, (data) => saveProfileAction(data), {
    successPath: (result) =>
      `/app/me/profile?saved=1${result.status === "saved" && result.resumeWarning ? "&resume=warn" : ""}#member-preview`,
    resultError: (result) => {
      if (result.status !== "conflict") return null;
      const fieldErrors: FieldErrors = {};
      for (const platform of result.conflicts) fieldErrors[platform] = [result.message];
      return { message: result.message, fieldErrors };
    },
  });
}

const emptySchema = z.object({});

export const regenerateProfileSlugAction = webAction<
  typeof emptySchema,
  ProfilePolicy,
  SlugRegenerateResult
>(
  {
    key: "profile.regenerate_slug",
    module: "profile",
    policy: (viewer: Viewer, _input: unknown, ctx: PolicyEvalContext) =>
      ownProfilePolicy(viewer, ctx),
    audit: {
      action: "profile.update",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      before: ({ result }) => ({ profileSlug: result.beforeSlug }),
      after: ({ result }) => ({ profileSlug: result.afterSlug }),
      meta: () => ({ source: "regenerate_slug" }),
    },
  },
  emptySchema,
  ({ tx, policy }) => regenerateOwnProfileSlug(policy.scope, tx),
);

export async function regenerateProfileSlugFormAction(
  _prev: FormState,
  _formData: FormData,
): Promise<FormState> {
  try {
    await regenerateProfileSlugAction({});
  } catch (error) {
    if (error instanceof RuleViolationError || error instanceof ForbiddenError) {
      return { status: "error", message: error.message, fieldErrors: {}, values: {} };
    }
    throw error;
  }
  redirect("/app/me/profile?slug=1");
}
