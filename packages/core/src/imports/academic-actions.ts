import { z } from "zod";

import { requireFreshAuth } from "../auth";
import {
  action,
  can,
  ForbiddenError,
  UnauthenticatedError,
  type PolicyEvalContext,
  type Viewer,
} from "../authz";
import { createAcademicImportContract, academicImportOptionsSchema } from "./academic-contract";
import { getImportJob, confirmImportJob, type ConfirmImportResult } from "./jobs";
import { runDryRunImport } from "./pipeline";

async function academicPolicy(viewer: Viewer, ctx: PolicyEvalContext, fresh: boolean) {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const decision = can(viewer, "imports:academics", {});
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  if (fresh) requireFreshAuth(viewer.session, 15);
  return { scope: await ctx.scopeFor("imports", "write"), actorUserId: viewer.userId };
}
const uploadSchema = z.strictObject({
  campusId: z.uuid(),
  options: academicImportOptionsSchema,
  fileName: z.string().min(1).max(255),
  bytes: z.instanceof(Uint8Array),
});
export const uploadAcademicImportAction = action<
  typeof uploadSchema,
  Awaited<ReturnType<typeof academicPolicy>>,
  { jobId: string }
>(
  {
    key: "import.academic.preview",
    module: "imports",
    policy: (viewer, _input, ctx) => academicPolicy(viewer, ctx, false),
    audit: {
      action: "import.dry_run",
      entityType: "import_job",
      entityId: ({ result }) => result.jobId,
      campusId: ({ input }) => input.campusId,
    },
  },
  uploadSchema,
  async ({ input, tx, policy }) => {
    const result = await runDryRunImport(
      policy.scope,
      createAcademicImportContract(input.options),
      {
        campusId: input.campusId,
        fileName: input.fileName,
        bytes: input.bytes,
        actorUserId: policy.actorUserId,
      },
      tx,
    );
    return { jobId: result.job.id };
  },
);
const confirmSchema = z.strictObject({ jobId: z.uuid() });
export const confirmAcademicImportAction = action<
  typeof confirmSchema,
  Awaited<ReturnType<typeof academicPolicy>>,
  ConfirmImportResult
>(
  {
    key: "import.academic.apply",
    module: "imports",
    policy: (viewer, _input, ctx) => academicPolicy(viewer, ctx, true),
    audit: {
      action: "import.apply",
      entityType: "import_job",
      entityId: ({ result }) => result.jobId,
      campusId: ({ result }) => result.campusId,
      meta: ({ result }) => ({ outcome: result.outcome, appliedRows: result.appliedRows }),
    },
  },
  confirmSchema,
  async ({ input, tx, policy }) => {
    const job = await getImportJob(policy.scope, input.jobId, tx);
    return confirmImportJob(
      policy.scope,
      createAcademicImportContract(job.context),
      { jobId: job.id, actorUserId: policy.actorUserId },
      tx,
    );
  },
);
