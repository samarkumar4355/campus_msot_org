import { and, eq } from "drizzle-orm";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "../authz";
import { assertValidScope } from "../dal";
import { createNotification } from "../notifications";
import { enqueueStudentRecompute } from "../scoring/recompute";
import {
  manualStatPayloadSchema,
  reviewManualStatsSchema,
  submitManualStatsSchema,
  type ManualStatPayload,
  type ManualStatPlatform,
} from "./input";

export * from "./input";
export { manualStatsMaintenanceJob, runManualStatsMaintenance } from "./jobs";

interface ManualStatsPolicy {
  readonly scope: Scope;
  readonly review: boolean;
}

export interface ManualStatsMutationResult {
  readonly id: string;
  readonly studentId: string;
  readonly campusId: string;
  readonly platform: ManualStatPlatform;
  readonly status: "pending" | "verified" | "rejected";
  readonly version: 1;
}

export interface OwnManualStatsItem {
  readonly accountId: string;
  readonly platform: ManualStatPlatform;
  readonly handle: string;
  readonly profileUrl: string;
  readonly pending: ManualStatPayload | null;
}

function assertManualPlatform(value: string): asserts value is ManualStatPlatform {
  if (!manualStatPayloadSchema.options.some((option) => option.shape.platform.value === value))
    throw new ValidationError("Manual stats are not supported for this platform.");
}

async function selfPolicy(viewer: Viewer, ctx: PolicyEvalContext): Promise<ManualStatsPolicy> {
  const decision = can(viewer, "manual_stats:submit", { studentId: viewer.student?.id });
  if (!decision.allowed) {
    if (!viewer.authenticated) throw new UnauthenticatedError();
    throw new ForbiddenError(decision.message, decision.reason);
  }
  return { scope: await ctx.scopeFor("manual_stats", "write"), review: false };
}

async function reviewPolicy(
  viewer: Viewer,
  input: { readonly id: string },
  ctx: PolicyEvalContext,
): Promise<ManualStatsPolicy> {
  const decision = can(viewer, "manual_stats:verify");
  if (!decision.allowed) {
    if (!viewer.authenticated) throw new UnauthenticatedError();
    throw new ForbiddenError(decision.message, decision.reason);
  }
  const scope = await ctx.scopeFor("manual_stats", "write");
  const [target] = await ctx.db
    .select({ studentId: schema.student.id, campusId: schema.student.campusId })
    .from(schema.manualStatSubmission)
    .innerJoin(schema.student, eq(schema.student.id, schema.manualStatSubmission.studentId))
    .where(
      and(
        eq(schema.manualStatSubmission.id, input.id),
        campusCondition(schema.student.campusId, scope.campusIds),
      ),
    );
  if (!target) throw new NotFoundError();
  const targetDecision = can(viewer, "manual_stats:verify", target);
  if (!targetDecision.allowed)
    throw new ForbiddenError(targetDecision.message, targetDecision.reason);
  return { scope, review: true };
}

export async function getOwnManualStats(
  scope: Scope,
  db: Executor = getDb(),
): Promise<OwnManualStatsItem[]> {
  assertValidScope(scope);
  if (!scope.ownStudentId || scope.audience !== "self") throw new NotFoundError();
  const rows = await db
    .select({ account: schema.externalAccount, submission: schema.manualStatSubmission })
    .from(schema.externalAccount)
    .leftJoin(
      schema.manualStatSubmission,
      and(
        eq(schema.manualStatSubmission.externalAccountId, schema.externalAccount.id),
        eq(schema.manualStatSubmission.status, "pending"),
      ),
    )
    .where(
      and(
        eq(schema.externalAccount.studentId, scope.ownStudentId),
        eq(schema.externalAccount.active, true),
      ),
    );
  return rows.flatMap(({ account, submission }) => {
    if (!["leetcode", "codechef", "gfg"].includes(account.platform)) return [];
    assertManualPlatform(account.platform);
    const pending = submission ? manualStatPayloadSchema.parse(submission.payload) : null;
    return [
      {
        accountId: account.id,
        platform: account.platform,
        handle: account.handle,
        profileUrl: account.profileUrl,
        pending,
      },
    ];
  });
}

export const submitManualStatsAction = action<
  typeof submitManualStatsSchema,
  ManualStatsPolicy,
  ManualStatsMutationResult
>(
  {
    key: "manual_stats.submit",
    module: "manual_stats",
    policy: (viewer, _input, ctx) => selfPolicy(viewer, ctx),
    audit: {
      action: "manual_stats.submit",
      entityType: "manual_stat_submission",
      entityId: ({ result }) => result.id,
      campusId: ({ result }) => result.campusId,
      meta: ({ result }) => ({ platform: result.platform, status: result.status }),
    },
  },
  submitManualStatsSchema,
  async ({ tx, policy, input }) => {
    const studentId = policy.scope.ownStudentId;
    if (!studentId) throw new NotFoundError();
    const [owner] = await tx
      .select({ campusId: schema.student.campusId })
      .from(schema.student)
      .where(
        and(
          eq(schema.student.id, studentId),
          campusCondition(schema.student.campusId, policy.scope.campusIds),
        ),
      )
      .for("update");
    if (!owner) throw new NotFoundError();
    const [account] = await tx
      .select()
      .from(schema.externalAccount)
      .where(
        and(
          eq(schema.externalAccount.studentId, studentId),
          eq(schema.externalAccount.platform, input.platform),
          eq(schema.externalAccount.active, true),
        ),
      )
      .for("update");
    if (!account) throw new NotFoundError("Link this platform before submitting stats.");
    const [existing] = await tx
      .select({ id: schema.manualStatSubmission.id })
      .from(schema.manualStatSubmission)
      .where(
        and(
          eq(schema.manualStatSubmission.studentId, studentId),
          eq(schema.manualStatSubmission.platform, input.platform),
          eq(schema.manualStatSubmission.status, "pending"),
        ),
      )
      .for("update");
    const payload = manualStatPayloadSchema.parse(input);
    const [submission] = existing
      ? await tx
          .update(schema.manualStatSubmission)
          .set({
            externalAccountId: account.id,
            payload,
            evidenceUrl: account.profileUrl,
            updatedAt: new Date(),
          })
          .where(eq(schema.manualStatSubmission.id, existing.id))
          .returning({ id: schema.manualStatSubmission.id })
      : await tx
          .insert(schema.manualStatSubmission)
          .values({
            studentId,
            externalAccountId: account.id,
            platform: input.platform,
            payload,
            evidenceUrl: account.profileUrl,
          })
          .returning({ id: schema.manualStatSubmission.id });
    if (!submission) throw new Error("Manual stats submission failed.");
    await tx
      .insert(schema.platformSyncState)
      .values({
        externalAccountId: account.id,
        status: "manual_pending",
        adapterVersion: "manual-1",
      })
      .onConflictDoUpdate({
        target: schema.platformSyncState.externalAccountId,
        set: { status: "manual_pending", failureReason: null, adapterVersion: "manual-1" },
      });
    await enqueueStudentRecompute(studentId, tx);
    return {
      id: submission.id,
      studentId,
      campusId: owner.campusId,
      platform: input.platform,
      status: "pending",
      version: 1,
    };
  },
);

const unavailable = "not_available" as const;
const available = "ok" as const;

function metricValues(payload: ManualStatPayload, reviewer: string, now: Date) {
  const common = {
    platform: payload.platform,
    source: "manual" as const,
    verifiedBy: reviewer,
    asOf: now,
    globalRank: null,
    streakCurrent: null,
    streakMax: null,
    lastContestDelta: null,
  };
  if (payload.platform === "leetcode") {
    return {
      ...common,
      rating: payload.contestRating ?? null,
      maxRating: null,
      rankTitle: payload.badge ?? null,
      maxRankTitle: null,
      stars: null,
      solvedTotal: payload.easy + payload.medium + payload.hard,
      solvedEasy: payload.easy,
      solvedMedium: payload.medium,
      solvedHard: payload.hard,
      contestsCount: payload.contestsAttended ?? null,
      problemPoints: payload.easy + payload.medium * 2 + payload.hard * 3,
      fieldAvailability: {
        rating: payload.contestRating === undefined ? unavailable : available,
        maxRating: unavailable,
        rankTitle: payload.badge === undefined ? unavailable : available,
        maxRankTitle: unavailable,
        lastContestDelta: unavailable,
        stars: unavailable,
        solvedTotal: available,
        solvedEasy: available,
        solvedMedium: available,
        solvedHard: available,
        contestsCount: payload.contestsAttended === undefined ? unavailable : available,
        globalRank: unavailable,
        streakCurrent: unavailable,
        streakMax: unavailable,
        submissionCalendar: unavailable,
        problemPoints: available,
      },
    };
  }
  if (payload.platform === "codechef") {
    return {
      ...common,
      rating: payload.rating,
      maxRating: payload.highest,
      rankTitle: null,
      maxRankTitle: null,
      stars: payload.stars,
      solvedTotal: payload.solved,
      solvedEasy: null,
      solvedMedium: null,
      solvedHard: null,
      contestsCount: payload.contests,
      problemPoints: null,
      fieldAvailability: {
        rating: available,
        maxRating: available,
        rankTitle: unavailable,
        maxRankTitle: unavailable,
        lastContestDelta: unavailable,
        stars: available,
        solvedTotal: available,
        solvedEasy: unavailable,
        solvedMedium: unavailable,
        solvedHard: unavailable,
        contestsCount: available,
        globalRank: unavailable,
        streakCurrent: unavailable,
        streakMax: unavailable,
        submissionCalendar: unavailable,
        problemPoints: unavailable,
      },
    };
  }
  return {
    ...common,
    rating: null,
    maxRating: null,
    rankTitle: null,
    maxRankTitle: null,
    stars: null,
    solvedTotal: payload.solved,
    solvedEasy: null,
    solvedMedium: null,
    solvedHard: null,
    contestsCount: null,
    problemPoints: null,
    fieldAvailability: {
      rating: unavailable,
      maxRating: unavailable,
      rankTitle: unavailable,
      maxRankTitle: unavailable,
      lastContestDelta: unavailable,
      stars: unavailable,
      solvedTotal: available,
      solvedEasy: unavailable,
      solvedMedium: unavailable,
      solvedHard: unavailable,
      contestsCount: unavailable,
      globalRank: unavailable,
      streakCurrent: unavailable,
      streakMax: unavailable,
      submissionCalendar: unavailable,
      problemPoints: unavailable,
    },
  };
}

export const reviewManualStatsAction = action<
  typeof reviewManualStatsSchema,
  ManualStatsPolicy,
  ManualStatsMutationResult
>(
  {
    key: "manual_stats.review",
    module: "manual_stats",
    policy: (viewer, input, ctx) => reviewPolicy(viewer, input, ctx),
    audit: {
      action: "manual_stats.review",
      entityType: "manual_stat_submission",
      entityId: ({ result }) => result.id,
      campusId: ({ result }) => result.campusId,
      meta: ({ result }) => ({ platform: result.platform, status: result.status }),
    },
  },
  reviewManualStatsSchema,
  async ({ tx, viewer, policy, input }) => {
    if (!viewer.authenticated) throw new UnauthenticatedError();
    const [row] = await tx
      .select({
        submission: schema.manualStatSubmission,
        campusId: schema.student.campusId,
        ownerUserId: schema.student.userId,
      })
      .from(schema.manualStatSubmission)
      .innerJoin(schema.student, eq(schema.student.id, schema.manualStatSubmission.studentId))
      .where(
        and(
          eq(schema.manualStatSubmission.id, input.id),
          campusCondition(schema.student.campusId, policy.scope.campusIds),
        ),
      )
      .for("update");
    if (!row || row.submission.status !== "pending") throw new NotFoundError();
    if (!row.ownerUserId) throw new ValidationError("The student needs an active account.");
    const payload = manualStatPayloadSchema.parse(row.submission.payload);
    const now = new Date();
    const status = input.decision;
    if (status === "verified") {
      const metrics = metricValues(payload, viewer.userId, now);
      await tx
        .insert(schema.codingMetricsCurrent)
        .values({ studentId: row.submission.studentId, ...metrics })
        .onConflictDoUpdate({
          target: [schema.codingMetricsCurrent.studentId, schema.codingMetricsCurrent.platform],
          set: metrics,
        });
      await tx
        .insert(schema.platformSyncState)
        .values({
          externalAccountId: row.submission.externalAccountId,
          status: "manual_verified",
          lastAttemptAt: now,
          lastSuccessAt: now,
          consecutiveFailures: 0,
          adapterVersion: "manual-1",
        })
        .onConflictDoUpdate({
          target: schema.platformSyncState.externalAccountId,
          set: {
            status: "manual_verified",
            lastAttemptAt: now,
            lastSuccessAt: now,
            nextDueAt: null,
            consecutiveFailures: 0,
            failureReason: null,
            adapterVersion: "manual-1",
          },
        });
    } else {
      const [state] = await tx
        .select({ lastSuccessAt: schema.platformSyncState.lastSuccessAt })
        .from(schema.platformSyncState)
        .where(eq(schema.platformSyncState.externalAccountId, row.submission.externalAccountId));
      await tx
        .insert(schema.platformSyncState)
        .values({
          externalAccountId: row.submission.externalAccountId,
          status: state?.lastSuccessAt ? "manual_verified" : "pending_first_sync",
          adapterVersion: "manual-1",
        })
        .onConflictDoUpdate({
          target: schema.platformSyncState.externalAccountId,
          set: {
            status: state?.lastSuccessAt ? "manual_verified" : "pending_first_sync",
            failureReason: null,
          },
        });
    }
    await tx
      .update(schema.manualStatSubmission)
      .set({
        status,
        reviewedBy: viewer.userId,
        reviewedAt: now,
        reason: input.studentReason ?? null,
      })
      .where(eq(schema.manualStatSubmission.id, row.submission.id));
    await enqueueStudentRecompute(row.submission.studentId, tx);
    const label =
      payload.platform === "gfg"
        ? "GFG"
        : payload.platform === "codechef"
          ? "CodeChef"
          : "LeetCode";
    await createNotification(tx, {
      userId: row.ownerUserId,
      kind: "manual_stats.decision",
      eventKey: `manual_stats.review:${row.submission.id}`,
      payload: {
        title: `${label} stats ${status === "verified" ? "verified" : "rejected"}`,
        message:
          status === "verified"
            ? "Your verified platform stats are now used in scoring."
            : `Your submitted platform stats were rejected.\n${input.studentReason}`,
        href: "/app/me/profile",
      },
    });
    return {
      id: row.submission.id,
      studentId: row.submission.studentId,
      campusId: row.campusId,
      platform: payload.platform,
      status,
      version: 1,
    };
  },
);
