"use server";

// HQ campus-admin management (Prompt 7.3; plan.md §4.2, §11.12, §10.1 items 3 and 5). Super Admin
// only, fresh re-authentication (15 min) for every role change, self-protection at the policy layer
// (can(..., { targetUserId })), and audits role.assign / role.revoke / role.title_change.
import { z } from "zod";

import { FreshAuthRequiredError, isFreshAuth } from "@campus-msot/core/auth";
import {
  assignStudentAdmin,
  changeAdminTitle,
  findUserIdByEmail,
  getGrantTargetUserId,
  getStudentUserId,
  inviteStaffAdmin,
  revokeAdminGrant,
  STAFF_ADMIN_TITLES,
  STUDENT_ADMIN_TITLES,
} from "@campus-msot/core/dal";
import { getSetting } from "@campus-msot/core/settings";

import type { FormState } from "@/lib/form-state";
import type { ActionHandlerArgs, PolicyEvalContext, Viewer } from "@campus-msot/core/authz";

import { webAction } from "@/lib/action";
import { checkbox, optionalText, requiredText } from "@/lib/form-schemas";
import { submitForm } from "@/lib/hq-form";
import { requireHqPolicy, type HqPolicyContext } from "@/lib/hq-policy";

const ADMINS_PATH = "/hq/admins";
/** plan.md §10.1 item 3: role changes need a sign-in or /reauth within 15 minutes. */
const FRESH_AUTH_MINUTES = 15;

type AdminArgs<S extends z.ZodType> = ActionHandlerArgs<z.output<S>, HqPolicyContext>;

/**
 * Admin-team policy: Super Admin (TOTP) via can("admin_team:manage", { targetUserId }) — which also
 * refuses changing one's own grants (layer 8, AC-ROLE-08) — then fresh re-authentication.
 */
async function adminTeamPolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  targetUserId: string | null,
): Promise<HqPolicyContext> {
  const policy = await requireHqPolicy(viewer, ctx, {
    action: "admin_team:manage",
    module: "admin_team",
    resource: targetUserId ? { targetUserId } : {},
  });
  if (!viewer.authenticated || !isFreshAuth(viewer.session, FRESH_AUTH_MINUTES)) {
    throw new FreshAuthRequiredError(FRESH_AUTH_MINUTES);
  }
  return policy;
}

// ── (a) Assign a student (President / VP / Other) ───────────────────────────────────────────────

const assignStudentSchema = z.object({
  campusId: z.uuid("Choose a campus."),
  studentId: z.uuid("Choose a student."),
  title: z.enum(STUDENT_ADMIN_TITLES, { error: "Choose President, Vice President or Other." }),
  note: optionalText(500),
});

async function assignStudentPolicy(
  viewer: Viewer,
  input: z.output<typeof assignStudentSchema>,
  ctx: PolicyEvalContext,
): Promise<HqPolicyContext> {
  return adminTeamPolicy(viewer, ctx, await getStudentUserId(ctx.db, input.studentId));
}

export const assignStudentAdminAction = webAction(
  {
    key: "role.assign_student",
    module: "admin_team",
    policy: assignStudentPolicy,
    audit: {
      action: "role.assign",
      entityType: "role_assignment",
      entityId: ({ result }) => result.grantId,
      campusId: ({ result }) => result.campusId,
      after: ({ result }) => ({
        userId: result.userId,
        role: "campus_admin",
        campusId: result.campusId,
        title: result.title,
      }),
      meta: ({ result, input }) => ({
        source: "student",
        studentId: result.studentId,
        note: input.note,
      }),
    },
  },
  assignStudentSchema,
  ({ input, tx, policy }: AdminArgs<typeof assignStudentSchema>) =>
    assignStudentAdmin(tx, { actorUserId: policy.actorUserId, ...input }),
);

export async function assignStudentAdminFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(assignStudentSchema, formData, (data) => assignStudentAdminAction(data), {
    successPath: () => `${ADMINS_PATH}?saved=assigned`,
    reauthNext: ADMINS_PATH,
  });
}

// ── (b) Invite staff (Campus Manager / Faculty Coordinator / Other) ─────────────────────────────

const inviteStaffSchema = z
  .object({
    campusId: z.uuid("Choose a campus."),
    name: requiredText(200, "Enter the person's name."),
    email: z
      .string({ error: "Enter an email address." })
      .trim()
      .toLowerCase()
      .pipe(z.email("Enter a valid email address.")),
    title: z.enum(STAFF_ADMIN_TITLES, {
      error: "Choose Campus Manager, Faculty Coordinator or Other.",
    }),
    domainException: checkbox,
    exceptionReason: optionalText(500),
  })
  .refine((d) => !d.domainException || (d.exceptionReason?.length ?? 0) >= 10, {
    path: ["exceptionReason"],
    message: "Explain the exception in at least 10 characters.",
  });

async function inviteStaffPolicy(
  viewer: Viewer,
  input: z.output<typeof inviteStaffSchema>,
  ctx: PolicyEvalContext,
): Promise<HqPolicyContext> {
  return adminTeamPolicy(viewer, ctx, await findUserIdByEmail(ctx.db, input.email));
}

export const inviteStaffAdminAction = webAction(
  {
    key: "role.invite_staff",
    module: "admin_team",
    policy: inviteStaffPolicy,
    audit: {
      action: "role.assign",
      entityType: "role_assignment",
      entityId: ({ result }) => result.grantId,
      campusId: ({ result }) => result.campusId,
      after: ({ result }) => ({
        userId: result.userId,
        role: "campus_admin",
        campusId: result.campusId,
        title: result.title,
      }),
      meta: ({ result, input }) => ({
        source: "staff_invite",
        mode: result.mode,
        createdUser: result.createdUser,
        domainAllowed: result.domainAllowed,
        domainException: result.domainException,
        exceptionReason: result.domainException ? input.exceptionReason : null,
      }),
    },
  },
  inviteStaffSchema,
  async ({ input, tx, policy, requestId }: AdminArgs<typeof inviteStaffSchema>) =>
    inviteStaffAdmin(tx, {
      actorUserId: policy.actorUserId,
      campusId: input.campusId,
      email: input.email,
      name: input.name,
      title: input.title,
      domainException: input.domainException,
      exceptionReason: input.exceptionReason,
      mfaRequired: await getSetting(tx, "security.requireMfaForCampusAdmins"),
      requestId: requestId ?? null,
    }),
);

export async function inviteStaffAdminFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(inviteStaffSchema, formData, (data) => inviteStaffAdminAction(data), {
    successPath: (result) =>
      `${ADMINS_PATH}?saved=${result.mode === "invited" ? "invited" : "granted"}`,
    reauthNext: ADMINS_PATH,
  });
}

// ── Revoke ──────────────────────────────────────────────────────────────────────────────────────

const revokeSchema = z.object({
  grantId: z.uuid(),
  reason: z
    .string({ error: "Give a reason." })
    .trim()
    .min(3, "Give a reason (at least 3 characters).")
    .max(500, "Use at most 500 characters."),
});

async function grantTargetPolicy(
  viewer: Viewer,
  input: { grantId: string },
  ctx: PolicyEvalContext,
): Promise<HqPolicyContext> {
  return adminTeamPolicy(viewer, ctx, await getGrantTargetUserId(ctx.db, input.grantId));
}

export const revokeAdminGrantAction = webAction(
  {
    key: "role.revoke",
    module: "admin_team",
    policy: grantTargetPolicy,
    audit: {
      action: "role.revoke",
      entityType: "role_assignment",
      entityId: ({ input }) => input.grantId,
      campusId: ({ result }) => result.after.campusId,
      before: ({ result }) => result.before,
      after: ({ result }) => result.after,
      meta: ({ result, input }) => ({
        reason: input.reason,
        userDisabled: result.userDisabled,
        sessionsRevoked: result.sessionsRevoked,
        invitesRevoked: result.invitesRevoked,
      }),
    },
  },
  revokeSchema,
  ({ input, tx, policy }: AdminArgs<typeof revokeSchema>) =>
    revokeAdminGrant(tx, { actorUserId: policy.actorUserId, ...input }),
);

export async function revokeAdminGrantFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(revokeSchema, formData, (data) => revokeAdminGrantAction(data), {
    successPath: () => `${ADMINS_PATH}?saved=revoked`,
    reauthNext: ADMINS_PATH,
  });
}

// ── Change title ────────────────────────────────────────────────────────────────────────────────

const titleSchema = z.object({
  grantId: z.uuid(),
  title: z.enum(["campus_manager", "faculty_coordinator", "president", "vice_president", "other"], {
    error: "Choose a title.",
  }),
});

export const changeAdminTitleAction = webAction(
  {
    key: "role.title_change",
    module: "admin_team",
    policy: grantTargetPolicy,
    audit: {
      action: "role.title_change",
      entityType: "role_assignment",
      entityId: ({ input }) => input.grantId,
      campusId: ({ result }) => result.after.campusId,
      before: ({ result }) => ({ title: result.before.title }),
      after: ({ result }) => ({ title: result.after.title }),
    },
  },
  titleSchema,
  ({ input, tx, policy }: AdminArgs<typeof titleSchema>) =>
    changeAdminTitle(tx, { actorUserId: policy.actorUserId, ...input }),
);

export async function changeAdminTitleFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(titleSchema, formData, (data) => changeAdminTitleAction(data), {
    successPath: () => `${ADMINS_PATH}?saved=title`,
    reauthNext: ADMINS_PATH,
  });
}
