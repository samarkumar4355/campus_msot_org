import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { JOB_RETRY_POLICY, schema } from "@campus-msot/db";

import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  type Scope,
} from "../authz";
import { transactionQueue } from "../jobs";
import { consume, hashRateLimitKey } from "../ratelimit";
import { enqueueGithubSync } from "../sync/github";
import { ossPolicySchema } from "./policy";
import { recomputeOssMetrics, scopedOssStudent } from "./store";

interface WritePolicy {
  readonly scope: Scope;
  readonly userId: string;
}
interface Disqualified {
  readonly studentId: string;
  readonly campusId: string;
  readonly prId: string;
  readonly reason: string;
}
const disqualifySchema = z.object({ prId: z.uuid(), reason: z.string().trim().min(1).max(500) });
export const disqualifyPrAction = action<typeof disqualifySchema, WritePolicy, Disqualified>(
  {
    key: "pr.disqualify",
    module: "open_source",
    policy: async (viewer, _input, ctx) => {
      if (!viewer.authenticated) throw new UnauthenticatedError();
      const decision = can(viewer, "open_source:disqualify");
      if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
      return { scope: await ctx.scopeFor("open_source", "write"), userId: viewer.userId };
    },
    audit: {
      action: "pr.disqualify",
      entityType: "gh_pull_request",
      entityId: ({ result }) => result.prId,
      campusId: ({ result }) => result.campusId,
      after: ({ result }) => ({ reason: result.reason }),
    },
  },
  disqualifySchema,
  async ({ tx, policy, input }) => {
    const [target] = await tx
      .select({ studentId: schema.ghPullRequest.studentId })
      .from(schema.ghPullRequest)
      .where(eq(schema.ghPullRequest.id, input.prId))
      .limit(1);
    if (!target) throw new NotFoundError();
    await tx
      .select({ id: schema.student.id })
      .from(schema.student)
      .where(eq(schema.student.id, target.studentId))
      .for("update");
    const subject = await scopedOssStudent(policy.scope, target.studentId, tx);
    const [pr] = await tx
      .select()
      .from(schema.ghPullRequest)
      .where(eq(schema.ghPullRequest.id, input.prId))
      .for("update")
      .limit(1);
    if (!pr || pr.studentId !== target.studentId) throw new NotFoundError();
    await tx
      .update(schema.ghPullRequest)
      .set({
        adminReason: input.reason,
        disqualifiedBy: policy.userId,
        qualifying: false,
        disqualifyReason: "admin_disqualified",
      })
      .where(eq(schema.ghPullRequest.id, pr.id));
    await recomputeOssMetrics(tx, pr.studentId);
    return {
      studentId: pr.studentId,
      campusId: subject.student.campusId,
      prId: pr.id,
      reason: input.reason,
    };
  },
);
interface PolicyResult {
  readonly id: string;
  readonly queued: boolean;
}
export const activateOssPolicyAction = action<
  typeof ossPolicySchema,
  { readonly userId: string },
  PolicyResult
>(
  {
    key: "oss.policy_activate",
    module: "open_source",
    policy: (viewer) => {
      if (!viewer.authenticated) throw new UnauthenticatedError();
      const decision = can(viewer, "open_source:configure");
      if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
      return { userId: viewer.userId };
    },
    audit: {
      action: "oss.policy_activate",
      entityType: "oss_policy_version",
      entityId: ({ result }) => result.id,
      after: ({ input }) => input,
    },
  },
  ossPolicySchema,
  async ({ tx, policy, input }) => {
    await tx.execute(sql`select pg_advisory_xact_lock(119845,116)`);
    await tx
      .update(schema.ossPolicyVersion)
      .set({ active: false })
      .where(eq(schema.ossPolicyVersion.active, true));
    const [version] = await tx
      .insert(schema.ossPolicyVersion)
      .values({ rules: input, active: true, createdBy: policy.userId })
      .returning();
    if (!version) throw new Error("OSS policy activation failed");
    // Each version gets its own singleton so an activation during an active sweep cannot be lost.
    const queued = await transactionQueue(tx).send(
      "oss.reclassify",
      { kind: "reclassify" },
      { ...JOB_RETRY_POLICY, singletonKey: `oss:${version.id}` },
    );
    return { id: version.id, queued: queued !== null };
  },
);
interface ResyncResult {
  readonly studentId: string;
  readonly queued: boolean;
}
const resyncSchema = z.object({});
export const resyncGithubAction = action<typeof resyncSchema, WritePolicy, ResyncResult>(
  {
    key: "github.resync",
    module: "profile",
    policy: async (viewer, _input, ctx) => {
      if (!viewer.authenticated) throw new UnauthenticatedError();
      const decision = can(viewer, "handles:update_own");
      if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
      return { scope: await ctx.scopeFor("profile", "write"), userId: viewer.userId };
    },
    audit: {
      action: "github.resync",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      meta: ({ result }) => ({ queued: result.queued }),
    },
  },
  resyncSchema,
  async ({ tx, policy }) => {
    const studentId = policy.scope.ownStudentId!;
    const [account] = await tx
      .select()
      .from(schema.externalAccount)
      .where(
        and(
          eq(schema.externalAccount.studentId, studentId),
          eq(schema.externalAccount.platform, "github"),
          eq(schema.externalAccount.active, true),
        ),
      )
      .limit(1);
    if (!account) throw new NotFoundError("Link a GitHub account first.");
    const budget = await consume(hashRateLimitKey("github-resync", policy.userId), 1, 300, {
      db: tx,
    });
    if (!budget.allowed)
      throw new ForbiddenError("A sync was requested recently. Try again in five minutes.");
    return { studentId, queued: (await enqueueGithubSync(tx, studentId)) !== null };
  },
);
