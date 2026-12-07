"use server";

import { can, ForbiddenError, UnauthenticatedError, type Scope } from "@campus-msot/core/authz";
import { retryFailedJob, retryJobSchema, type RetryJobInput } from "@campus-msot/core/jobs";

import type { FormState } from "@/lib/form-state";

import { webAction } from "@/lib/action";
import { submitForm } from "@/lib/hq-form";

interface JobsPolicy {
  readonly scope: Scope;
}

export const retryJobAction = webAction<typeof retryJobSchema, JobsPolicy, RetryJobInput>(
  {
    key: "jobs.retry",
    module: "integrations",
    policy: async (viewer, _input, ctx) => {
      if (!viewer.authenticated) throw new UnauthenticatedError();
      const decision = can(viewer, "integrations:configure");
      if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
      return { scope: await ctx.scopeFor("integrations", "write") };
    },
    audit: {
      action: "jobs.retry",
      entityType: "background_job",
      entityId: ({ result }) => result.jobId,
      meta: ({ result }) => ({ queue: result.queue }),
    },
  },
  retryJobSchema,
  ({ input, tx, policy }) => retryFailedJob(policy.scope, input, tx),
);

export async function retryJobFormAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(retryJobSchema.strip(), formData, (data) => retryJobAction(data), {
    successPath: () => "/hq/jobs?retried=1",
  });
}
