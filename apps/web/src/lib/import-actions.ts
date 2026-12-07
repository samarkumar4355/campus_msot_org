"use server";

// Student CSV import (Prompt 9.3; plan.md §6.5, §14.1.1, §14.1.2). Campus admins import into their own
// campus (from the grant); HQ chooses the campus. Every step goes through `webAction` (viewer → Zod →
// policy with `can("imports:students")` and the `imports` Scope → transaction → audit). Jobs outside
// the caller's scope are "not found", so job ids cannot be probed across campuses.
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  can,
  ForbiddenError,
  UnauthenticatedError,
  ValidationError,
  type ActionHandlerArgs,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "@campus-msot/core/authz";
import { RuleViolationError } from "@campus-msot/core/dal";
import {
  getImportJob,
  confirmImportJob,
  ImportFileRejectionError,
  MAX_IMPORT_BYTES,
  runDryRunImport,
  sendImportActivationEmails,
  STUDENT_IMPORT_CONTRACT,
} from "@campus-msot/core/imports";

import type { FormState } from "@/lib/form-state";

import { webAction } from "@/lib/action";
import { checkbox } from "@/lib/form-schemas";
import { submitForm } from "@/lib/hq-form";

interface ImportPolicyContext {
  readonly scope: Scope;
  readonly actorUserId: string;
}

type ImportArgs<S extends z.ZodType> = ActionHandlerArgs<z.output<S>, ImportPolicyContext>;

async function importPolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  requestedCampusId?: string | null,
): Promise<ImportPolicyContext> {
  const decision = can(viewer, "imports:students", {});
  if (!decision.allowed) {
    if (decision.reason === "unauthenticated") throw new UnauthenticatedError();
    throw new ForbiddenError(decision.message, decision.reason);
  }
  if (!viewer.authenticated) throw new UnauthenticatedError();
  // A campus admin naming another campus is refused here (DS-1, `campus_scope_mismatch`).
  const scope = await ctx.scopeFor(
    "imports",
    "write",
    requestedCampusId ? { requestedCampusId } : undefined,
  );
  return { scope, actorUserId: viewer.userId };
}

function jobPath(zone: "admin" | "hq", jobId: string): string {
  return `/${zone}/imports/${jobId}`;
}

function readZone(formData: FormData): "admin" | "hq" {
  return formData.get("zone") === "hq" ? "hq" : "admin";
}

// ── Upload → dry run ────────────────────────────────────────────────────────────────────────────

const uploadSchema = z.object({
  fileName: z.string().trim().min(1).max(500),
  bytes: z.instanceof(Uint8Array),
  campusId: z.uuid().optional(),
});

export const uploadStudentImportAction = webAction(
  {
    key: "import.dry_run",
    module: "imports",
    policy: (viewer: Viewer, input: z.output<typeof uploadSchema>, ctx: PolicyEvalContext) =>
      importPolicy(viewer, ctx, input.campusId ?? null),
    audit: {
      action: "import.dry_run",
      entityType: "import_job",
      entityId: ({ result }) => result.jobId,
      campusId: ({ result }) => result.campusId,
      meta: ({ result }) => ({
        kind: "students",
        fileName: result.fileName,
        fileSha256: result.fileSha256,
        summary: result.summary,
      }),
    },
  },
  uploadSchema,
  async ({ input, tx, policy }: ImportArgs<typeof uploadSchema>) => {
    const res = await runDryRunImport(
      policy.scope,
      STUDENT_IMPORT_CONTRACT,
      {
        fileName: input.fileName,
        bytes: input.bytes,
        campusId: input.campusId ?? null,
        actorUserId: policy.actorUserId,
      },
      tx,
    );
    return {
      jobId: res.job.id,
      campusId: res.job.campusId,
      fileName: res.job.fileName,
      fileSha256: res.job.fileSha256,
      summary: res.summary,
    };
  },
);

/** Upload form: client-side checks are repeated here (type, size); the parser re-checks everything. */
export async function uploadStudentImportFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const zone = readZone(formData);
  const rawCampus = formData.get("campusId");
  const campusId = zone === "hq" && typeof rawCampus === "string" ? rawCampus.trim() : "";
  const values: Record<string, string> = campusId ? { campusId } : {};
  const fail = (message: string, fieldErrors: Record<string, string[]> = {}): FormState => ({
    status: "error",
    message,
    fieldErrors,
    values,
  });

  if (zone === "hq" && !z.uuid().safeParse(campusId).success) {
    return fail("Choose the campus to import into.", { campusId: ["Choose a campus."] });
  }
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return fail("Choose a CSV file to upload.", { file: ["Choose a CSV file to upload."] });
  }
  if (!/\.csv$/i.test(file.name)) {
    return fail("Upload a .csv file. In Excel use “Save As → CSV UTF-8 (Comma delimited)”.", {
      file: ["The file must end in .csv."],
    });
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return fail("The file is larger than 2 MB. Split it into smaller files and upload each one.", {
      file: ["Maximum size is 2 MB."],
    });
  }

  let jobId: string;
  try {
    const result = await uploadStudentImportAction({
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      ...(zone === "hq" ? { campusId } : {}),
    });
    jobId = result.jobId;
  } catch (error) {
    if (error instanceof ImportFileRejectionError) {
      const details = error.details.length > 1 ? error.details : [];
      return fail(error.message, details.length > 0 ? { file: [...details] } : {});
    }
    if (error instanceof RuleViolationError) {
      return fail(error.message, error.field ? { [error.field]: [error.message] } : {});
    }
    if (error instanceof ValidationError) {
      return fail("The upload could not be read. Choose the file again and retry.");
    }
    if (error instanceof ForbiddenError) return fail(error.message);
    throw error;
  }
  redirect(jobPath(zone, jobId));
}

// ── Confirm → apply ─────────────────────────────────────────────────────────────────────────────

const jobSchema = z.object({ jobId: z.uuid("Missing import id.") });

export const confirmStudentImportAction = webAction(
  {
    key: "import.apply",
    module: "imports",
    policy: async (viewer: Viewer, input: z.output<typeof jobSchema>, ctx: PolicyEvalContext) => {
      const policy = await importPolicy(viewer, ctx);
      await getImportJob(policy.scope, input.jobId, ctx.db);
      return policy;
    },
    audit: {
      action: "import.apply",
      entityType: "import_job",
      entityId: ({ result }) => result.jobId,
      campusId: ({ result }) => result.campusId,
      meta: ({ result }) => ({
        outcome: result.outcome,
        failureReason: result.failureReason,
        createCount: result.summary.createCount,
        updateCount: result.summary.updateCount,
        unchangedCount: result.summary.unchangedCount,
        rejectCount: result.summary.rejectCount,
        appliedRows: result.appliedRows,
        createdStudents: result.createdCount,
      }),
    },
  },
  jobSchema,
  ({ input, tx, policy }: ImportArgs<typeof jobSchema>) =>
    confirmImportJob(
      policy.scope,
      STUDENT_IMPORT_CONTRACT,
      { jobId: input.jobId, actorUserId: policy.actorUserId },
      tx,
    ),
);

// ── Activation emails ───────────────────────────────────────────────────────────────────────────

export const sendStudentImportActivationsAction = webAction(
  {
    key: "import.activation_send",
    module: "imports",
    policy: (viewer: Viewer, _input: z.output<typeof jobSchema>, ctx: PolicyEvalContext) =>
      importPolicy(viewer, ctx),
    audit: {
      action: "import.activation_send",
      entityType: "import_job",
      entityId: ({ result }) => result.jobId,
      campusId: ({ result }) => result.campusId,
      meta: ({ result }) => ({
        queued: result.queued,
        remaining: result.remaining,
      }),
    },
  },
  jobSchema,
  ({ input, tx, policy }: ImportArgs<typeof jobSchema>) =>
    sendImportActivationEmails(
      policy.scope,
      { jobId: input.jobId, actorUserId: policy.actorUserId },
      tx,
    ),
);

const confirmFormSchema = z.object({
  jobId: z.uuid("Missing import id."),
  zone: z.enum(["admin", "hq"]).optional(),
  sendActivation: checkbox,
});

/** Confirm form: apply, then (optional, off by default) send activation emails in a second step. */
export async function confirmStudentImportFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const zone = readZone(formData);
  const rawJobId = formData.get("jobId");
  const jobId = typeof rawJobId === "string" ? rawJobId : "";
  return submitForm(
    confirmFormSchema,
    formData,
    async (data) => {
      const result = await confirmStudentImportAction({ jobId: data.jobId });
      let emails: "none" | "queued" | "error" = "none";
      if (result.outcome === "applied" && data.sendActivation) {
        try {
          await sendStudentImportActivationsAction({ jobId: data.jobId });
          emails = "queued";
        } catch (error) {
          // The import itself is committed; the job page offers "Send activation emails" again.
          if (error instanceof RuleViolationError) emails = "error";
          else throw error;
        }
      }
      return { jobId: data.jobId, outcome: result.outcome, emails };
    },
    {
      reauthNext: jobPath(zone, jobId),
      successPath: (r) =>
        `${jobPath(zone, r.jobId)}?saved=${r.outcome}${r.emails === "none" ? "" : `&emails=${r.emails}`}`,
    },
  );
}

const sendFormSchema = z.object({
  jobId: z.uuid("Missing import id."),
  zone: z.enum(["admin", "hq"]).optional(),
});

export async function sendStudentImportActivationsFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const zone = readZone(formData);
  return submitForm(
    sendFormSchema,
    formData,
    async (data) => {
      await sendStudentImportActivationsAction({ jobId: data.jobId });
      return data.jobId;
    },
    { successPath: (jobId) => `${jobPath(zone, jobId)}?saved=emails` },
  );
}
