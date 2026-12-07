"use server";

// Student roster CRUD, lifecycle, resend activation, and HQ transfer (Prompt 8.3; plan.md §11.11,
// §6.5, §19.2, §14.3). Every mutation goes through `webAction` (getViewer → Zod strict → policy →
// transaction → writeAudit) and maps constraint / domain rules to friendly FormState errors.
import { z } from "zod";

import { writeAudit } from "@campus-msot/core/audit";
import { isFreshAuth } from "@campus-msot/core/auth";
import {
  auditActorFromViewer,
  can,
  ForbiddenError,
  UnauthenticatedError,
  type ActionHandlerArgs,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "@campus-msot/core/authz";
import {
  createStudent,
  deactivateStudent,
  reactivateStudent,
  resendStudentActivation,
  transferStudent,
  updateStudent,
} from "@campus-msot/core/dal";

import type { FormState } from "@/lib/form-state";

import { webAction } from "@/lib/action";
import { checkbox, optionalText, optionalUuid, requiredText } from "@/lib/form-schemas";
import { formDataToObject } from "@/lib/form-state";
import { submitForm } from "@/lib/hq-form";

interface StudentActionPolicyContext {
  readonly scope: Scope;
  readonly actorUserId: string;
  readonly hasFreshAuth: boolean;
}

type StudentArgs<S extends z.ZodType> = ActionHandlerArgs<z.output<S>, StudentActionPolicyContext>;

async function studentPolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  options: {
    readonly action:
      "students:create" | "students:update" | "students:deactivate" | "students:transfer";
    readonly requestedCampusId?: string | null;
  },
): Promise<StudentActionPolicyContext> {
  const decision = can(viewer, options.action, {});
  if (!decision.allowed) {
    if (decision.reason === "unauthenticated") throw new UnauthenticatedError();
    throw new ForbiddenError(decision.message, decision.reason);
  }
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const scope = await ctx.scopeFor("students", "write", {
    ...(options.requestedCampusId ? { requestedCampusId: options.requestedCampusId } : {}),
  });
  return {
    scope,
    actorUserId: viewer.userId,
    hasFreshAuth: isFreshAuth(viewer.session, 15),
  };
}

const zoneSchema = z.enum(["admin", "hq"]).optional();
const phoneSchema = z.preprocess(
  (v) => {
    if (v === undefined) return undefined;
    if (typeof v === "string" && v.trim() === "") return null;
    return v;
  },
  z
    .string()
    .trim()
    .max(32, "Phone number must be at most 32 characters.")
    .regex(/^\+?[0-9\s()-]{7,20}$/, "Enter a valid phone number (7–20 digits).")
    .nullable()
    .optional(),
);

function basePath(zone: "admin" | "hq" | undefined): string {
  return zone === "hq" ? "/hq/students" : "/admin/students";
}

function readZone(formData: FormData): "admin" | "hq" {
  const raw = formDataToObject(formData).zone;
  return raw === "hq" ? "hq" : "admin";
}

// ── Create ──────────────────────────────────────────────────────────────────────────────────────

const createStudentSchema = z.object({
  campusId: optionalUuid("Choose a valid campus."),
  rollNo: requiredText(40, "Enter the roll number."),
  fullName: requiredText(200, "Enter the student's full name."),
  officialEmail: z
    .string({ error: "Enter an official email address." })
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter a valid email address.")),
  batchId: z.uuid("Choose a batch."),
  sectionId: optionalUuid("Choose a valid section."),
  phone: phoneSchema,
  track: optionalText(80),
  zone: zoneSchema,
});

export const createStudentAction = webAction(
  {
    key: "student.create",
    module: "students",
    policy: (
      viewer: Viewer,
      input: z.output<typeof createStudentSchema>,
      ctx: PolicyEvalContext,
    ): Promise<StudentActionPolicyContext> =>
      studentPolicy(viewer, ctx, {
        action: "students:create",
        requestedCampusId: input.campusId ?? null,
      }),
    audit: {
      action: "student.create",
      entityType: "student",
      entityId: ({ result }) => result.id,
      campusId: ({ result }) => result.campusId,
      after: ({ result }) => result,
    },
  },
  createStudentSchema,
  ({ input, tx, policy }: StudentArgs<typeof createStudentSchema>) =>
    createStudent(policy.scope, tx, input),
);

export async function createStudentFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const zone = readZone(formData);
  return submitForm(createStudentSchema, formData, (data) => createStudentAction(data), {
    successPath: (result) => `${basePath(zone)}/${result.id}?saved=created`,
    reauthNext: `${basePath(zone)}/new`,
  });
}

// ── Update ──────────────────────────────────────────────────────────────────────────────────────

const updateStudentSchema = z.object({
  studentId: z.uuid("Missing student id."),
  rollNo: requiredText(40, "Enter the roll number."),
  fullName: requiredText(200, "Enter the student's full name."),
  officialEmail: z
    .string({ error: "Enter an official email address." })
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter a valid email address.")),
  batchId: z.uuid("Choose a batch."),
  sectionId: optionalUuid("Choose a valid section."),
  phone: phoneSchema,
  track: optionalText(80),
  zone: zoneSchema,
});

export const updateStudentAction = webAction(
  {
    key: "student.update",
    module: "students",
    policy: (
      viewer: Viewer,
      _input: unknown,
      ctx: PolicyEvalContext,
    ): Promise<StudentActionPolicyContext> =>
      studentPolicy(viewer, ctx, { action: "students:update" }),
    audit: {
      action: "student.update",
      entityType: "student",
      entityId: ({ result }) => result.after.id,
      campusId: ({ result }) => result.after.campusId,
      before: ({ result }) => result.before,
      after: ({ result }) => result.after,
    },
  },
  updateStudentSchema,
  ({ input, tx, policy }: StudentArgs<typeof updateStudentSchema>) =>
    updateStudent(policy.scope, tx, input),
);

export async function updateStudentFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const zone = readZone(formData);
  return submitForm(updateStudentSchema, formData, (data) => updateStudentAction(data), {
    successPath: (result) => `${basePath(zone)}/${result.after.id}?saved=updated`,
    reauthNext: basePath(zone),
  });
}

// ── Deactivate ──────────────────────────────────────────────────────────────────────────────────

const deactivateStudentSchema = z.object({
  studentId: z.uuid("Missing student id."),
  reason: requiredText(500, "Give a reason for deactivating."),
  revokeAdminGrant: checkbox.optional(),
  zone: zoneSchema,
});

export const deactivateStudentAction = webAction(
  {
    key: "student.deactivate",
    module: "students",
    policy: (
      viewer: Viewer,
      _input: unknown,
      ctx: PolicyEvalContext,
    ): Promise<StudentActionPolicyContext> =>
      studentPolicy(viewer, ctx, { action: "students:deactivate" }),
    audit: {
      action: "student.deactivate",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      before: ({ result }) => result.before,
      after: ({ result }) => result.after,
      meta: ({ result }) => ({
        hasActiveAdminGrant: result.hasActiveAdminGrant,
        revokedGrantId: result.revokedGrant?.before.grantId ?? null,
        sessionsRevoked: result.sessionsRevoked,
      }),
    },
  },
  deactivateStudentSchema,
  async ({ input, tx, policy, viewer, requestId }: StudentArgs<typeof deactivateStudentSchema>) => {
    const result = await deactivateStudent(policy.scope, tx, {
      studentId: input.studentId,
      actorUserId: policy.actorUserId,
      reason: input.reason,
      revokeAdminGrant: input.revokeAdminGrant === true,
      hasFreshAuth: policy.hasFreshAuth,
    });
    if (result.revokedGrant) {
      await writeAudit(
        {
          actor: auditActorFromViewer(viewer),
          action: "role.revoke",
          entityType: "role_assignment",
          entityId: result.revokedGrant.before.grantId,
          campusId: result.revokedGrant.before.campusId,
          before: result.revokedGrant.before,
          after: result.revokedGrant.after,
          meta: {
            reason: `Student deactivated: ${input.reason}`,
            source: "student.deactivate",
            studentId: result.studentId,
          },
          requestId: requestId ?? null,
        },
        tx,
      );
    }
    return result;
  },
);

export async function deactivateStudentFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const zone = readZone(formData);
  const rawId = formDataToObject(formData).studentId;
  const studentId = typeof rawId === "string" ? rawId : "";
  return submitForm(deactivateStudentSchema, formData, (data) => deactivateStudentAction(data), {
    successPath: (result) =>
      `${basePath(zone)}/${result.studentId}?saved=${result.hasActiveAdminGrant ? "deactivated_grant_pending" : "deactivated"}`,
    reauthNext: studentId ? `${basePath(zone)}/${studentId}` : basePath(zone),
  });
}

// ── Reactivate ──────────────────────────────────────────────────────────────────────────────────

const reactivateStudentSchema = z.object({
  studentId: z.uuid("Missing student id."),
  reason: requiredText(500, "Give a reason for reactivating."),
  zone: zoneSchema,
});

export const reactivateStudentAction = webAction(
  {
    key: "student.reactivate",
    module: "students",
    policy: (
      viewer: Viewer,
      _input: unknown,
      ctx: PolicyEvalContext,
    ): Promise<StudentActionPolicyContext> =>
      studentPolicy(viewer, ctx, { action: "students:deactivate" }),
    audit: {
      action: "student.reactivate",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      before: ({ result }) => result.before,
      after: ({ result }) => result.after,
      meta: ({ result }) => ({ reason: result.reason }),
    },
  },
  reactivateStudentSchema,
  ({ input, tx, policy }: StudentArgs<typeof reactivateStudentSchema>) =>
    reactivateStudent(policy.scope, tx, {
      studentId: input.studentId,
      reason: input.reason,
    }),
);

export async function reactivateStudentFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const zone = readZone(formData);
  return submitForm(reactivateStudentSchema, formData, (data) => reactivateStudentAction(data), {
    successPath: (result) => `${basePath(zone)}/${result.studentId}?saved=reactivated`,
    reauthNext: basePath(zone),
  });
}

// ── Resend activation ───────────────────────────────────────────────────────────────────────────

const resendActivationSchema = z.object({
  studentId: z.uuid("Missing student id."),
  zone: zoneSchema,
});

export const resendStudentActivationAction = webAction(
  {
    key: "student.resend_activation",
    module: "students",
    policy: (
      viewer: Viewer,
      _input: unknown,
      ctx: PolicyEvalContext,
    ): Promise<StudentActionPolicyContext> =>
      studentPolicy(viewer, ctx, { action: "students:update" }),
    audit: {
      action: "student.resend_activation",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      meta: ({ result }) => ({ studentId: result.studentId }),
    },
  },
  resendActivationSchema,
  ({ input, tx, policy, requestId }: StudentArgs<typeof resendActivationSchema>) =>
    resendStudentActivation(policy.scope, tx, {
      studentId: input.studentId,
      requestId: requestId ?? null,
    }),
);

export async function resendStudentActivationFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const zone = readZone(formData);
  return submitForm(
    resendActivationSchema,
    formData,
    (data) => resendStudentActivationAction(data),
    {
      successPath: (result) => `${basePath(zone)}/${result.studentId}?saved=activation_sent`,
      reauthNext: basePath(zone),
    },
  );
}

// ── HQ Transfer ─────────────────────────────────────────────────────────────────────────────────

const transferStudentSchema = z.object({
  studentId: z.uuid("Missing student id."),
  targetCampusId: z.uuid("Choose a target campus."),
  targetBatchId: z.uuid("Choose a target batch."),
  targetSectionId: optionalUuid("Choose a valid target section."),
  rollNo: optionalText(40),
  reason: requiredText(500, "Give a reason for the transfer."),
  confirmRevokeGrant: checkbox.optional(),
});

export const transferStudentAction = webAction(
  {
    key: "student.transfer",
    module: "students",
    policy: (
      viewer: Viewer,
      _input: unknown,
      ctx: PolicyEvalContext,
    ): Promise<StudentActionPolicyContext> =>
      studentPolicy(viewer, ctx, { action: "students:transfer" }),
    audit: {
      action: "student.transfer",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      before: ({ result }) => result.before,
      after: ({ result }) => result.after,
      meta: ({ result }) => ({
        reason: result.reason,
        revokedGrantId: result.revokedGrant?.before.grantId ?? null,
      }),
    },
  },
  transferStudentSchema,
  async ({ input, tx, policy, viewer, requestId }: StudentArgs<typeof transferStudentSchema>) => {
    const result = await transferStudent(policy.scope, tx, {
      studentId: input.studentId,
      actorUserId: policy.actorUserId,
      targetCampusId: input.targetCampusId,
      targetBatchId: input.targetBatchId,
      targetSectionId: input.targetSectionId ?? null,
      rollNo: input.rollNo ?? null,
      reason: input.reason,
      confirmRevokeGrant: input.confirmRevokeGrant === true,
      hasFreshAuth: policy.hasFreshAuth,
    });
    if (result.revokedGrant) {
      await writeAudit(
        {
          actor: auditActorFromViewer(viewer),
          action: "role.revoke",
          entityType: "role_assignment",
          entityId: result.revokedGrant.before.grantId,
          campusId: result.revokedGrant.before.campusId,
          before: result.revokedGrant.before,
          after: result.revokedGrant.after,
          meta: {
            reason: `Campus transfer: ${input.reason}`,
            source: "student.transfer",
            studentId: result.studentId,
          },
          requestId: requestId ?? null,
        },
        tx,
      );
    }
    return result;
  },
);

export async function transferStudentFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const rawId = formDataToObject(formData).studentId;
  const studentId = typeof rawId === "string" ? rawId : "";
  return submitForm(transferStudentSchema, formData, (data) => transferStudentAction(data), {
    successPath: (result) => `/hq/students/${result.studentId}?saved=transferred`,
    reauthNext: studentId ? `/hq/students/${studentId}` : "/hq/students",
  });
}
