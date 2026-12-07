import { and, eq, isNull, sql } from "drizzle-orm";

import { schema, type Executor, type Transaction } from "@campus-msot/db";

import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  recordAuthzDenied,
  UnauthenticatedError,
  ValidationError,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "../authz";
import { createNotification } from "../notifications";
import { enqueueStudentRecompute } from "../scoring/recompute";
import {
  editWorkSchema,
  reviewWorkSchema,
  workContentSchema,
  workTargetSchema,
  type WorkContent,
  type WorkTarget,
} from "./input";
import { transitionWork, type WorkEvent } from "./state";
import { readContent, writeContent, type WorkItemRow } from "./store";

interface WorkPolicy {
  readonly scope: Scope;
  readonly review: boolean;
}
export interface WorkMutationResult {
  readonly id: string;
  readonly studentId: string;
  readonly campusId: string;
  readonly status: WorkItemRow["status"];
  readonly version: number;
  readonly deletedAt: Date | null;
}
function result(item: WorkItemRow): WorkMutationResult {
  return {
    id: item.id,
    studentId: item.studentId,
    campusId: item.campusId,
    status: item.status,
    version: item.version,
    deletedAt: item.deletedAt,
  };
}
function assertAccess(viewer: Viewer, policy: WorkPolicy, item: WorkItemRow): void {
  const scope = policy.scope;
  if (
    (scope.campusIds !== "all" && !scope.campusIds.includes(item.campusId)) ||
    (!policy.review && item.studentId !== scope.ownStudentId)
  )
    throw new NotFoundError();
  const decision = can(viewer, policy.review ? "work_items:verify" : "work_items:mutate_own", {
    studentId: item.studentId,
    campusId: item.campusId,
  });
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
}
async function policyFor(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  review: boolean,
  target?: WorkTarget,
): Promise<WorkPolicy> {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const decision = can(viewer, review ? "work_items:verify" : "work_items:mutate_own");
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  // An admin who is also a student retains their own work independently of their admin grant.
  const scope = await ctx.scopeFor(review ? "work_items" : "profile", "write");
  const policy = { scope, review };
  if (target) {
    const [item] = await ctx.db
      .select()
      .from(schema.workItem)
      .where(eq(schema.workItem.id, target.id));
    if (!item) throw new NotFoundError();
    if (scope.campusIds !== "all" && !scope.campusIds.includes(item.campusId)) {
      await recordAuthzDenied(
        {
          viewer,
          actionKey: review ? "work.review" : "work.mutate",
          module: "work_items",
          assignedCampusId: scope.campusIds[0],
          requestedCampusId: item.campusId,
          entityId: item.id,
        },
        { db: ctx.db },
      );
      throw new NotFoundError();
    }
    assertAccess(viewer, policy, item);
  }
  return policy;
}
async function lockStudent(tx: Executor, id: string) {
  const [owner] = await tx
    .select()
    .from(schema.student)
    .where(eq(schema.student.id, id))
    .for("update");
  if (!owner || owner.status !== "active") throw new NotFoundError("Active student not found.");
  return owner;
}
async function lockTarget(
  tx: Executor,
  viewer: Viewer,
  policy: WorkPolicy,
  target: WorkTarget,
): Promise<WorkItemRow> {
  const [candidate] = await tx
    .select({ studentId: schema.workItem.studentId })
    .from(schema.workItem)
    .where(eq(schema.workItem.id, target.id));
  if (!candidate) throw new NotFoundError();
  const owner = await lockStudent(tx, candidate.studentId);
  const [item] = await tx
    .select()
    .from(schema.workItem)
    .where(
      and(
        eq(schema.workItem.id, target.id),
        isNull(schema.workItem.deletedAt),
        isNull(schema.workItem.archivedAt),
      ),
    )
    .for("update");
  if (!item) throw new NotFoundError();
  assertAccess(viewer, policy, { ...item, campusId: owner.campusId });
  if (item.version !== target.version)
    throw new ValidationError("This item changed. Reload before continuing.");
  return item;
}
const limits: Readonly<Partial<Record<WorkContent["kind"], number>>> = {
  project: 20,
  achievement: 50,
  certificate: 50,
};
async function checkLimit(
  tx: Executor,
  studentId: string,
  kind: WorkContent["kind"],
): Promise<void> {
  const limit = limits[kind];
  if (!limit) return;
  const [count] = await tx
    .select({ value: sql<number>`count(*)::int` })
    .from(schema.workItem)
    .where(
      and(
        eq(schema.workItem.studentId, studentId),
        eq(schema.workItem.kind, kind),
        isNull(schema.workItem.deletedAt),
        isNull(schema.workItem.archivedAt),
        sql`NOT EXISTS (SELECT 1 FROM work_item parent WHERE parent.id = ${schema.workItem.supersedesId} AND parent.status = 'verified' AND parent.deleted_at IS NULL AND parent.archived_at IS NULL)`,
      ),
    );
  if ((count?.value ?? 0) >= limit)
    throw new ValidationError(`At most ${limit} ${kind} items are allowed.`);
}
function audit(name: string) {
  return {
    action: name,
    entityType: "work_item",
    entityId: ({ result: item }: { result: WorkMutationResult }) => item.id,
    campusId: ({ result: item }: { result: WorkMutationResult }) => item.campusId,
    after: ({ result: item }: { result: WorkMutationResult }) => item,
  };
}
export const createWorkDraftAction = action<
  typeof workContentSchema,
  WorkPolicy,
  WorkMutationResult
>(
  {
    key: "work.create",
    module: "work_items",
    policy: (viewer, _input, ctx) => policyFor(viewer, ctx, false),
    audit: audit("work.create"),
  },
  workContentSchema,
  async ({ tx, policy, input }) => {
    const studentId = policy.scope.ownStudentId;
    if (!studentId) throw new ForbiddenError("A student record is required.");
    const owner = await lockStudent(tx, studentId);
    if (policy.scope.campusIds !== "all" && !policy.scope.campusIds.includes(owner.campusId))
      throw new NotFoundError();
    await checkLimit(tx, studentId, input.kind);
    const [item] = await tx
      .insert(schema.workItem)
      .values({ studentId, campusId: owner.campusId, kind: input.kind, title: input.title })
      .returning();
    if (!item) throw new Error("Work draft insert failed.");
    await writeContent(tx, item, input);
    return result(item);
  },
);
function simpleAction(event: Extract<WorkEvent, "submit" | "withdraw" | "delete">) {
  const key = `work.${event}`;
  return action<typeof workTargetSchema, WorkPolicy, WorkMutationResult>(
    {
      key,
      module: "work_items",
      policy: (viewer, input, ctx) => policyFor(viewer, ctx, false, input),
      audit: audit(key),
    },
    workTargetSchema,
    async ({ tx, viewer, policy, input }) => {
      const item = await lockTarget(tx, viewer, policy, input);
      const next = transitionWork(item, event);
      if (event === "submit") await readContent(tx, item);
      const [updated] = await tx
        .update(schema.workItem)
        .set(
          next === "deleted"
            ? { deletedAt: new Date() }
            : {
                status: next,
                submittedAt:
                  next === "pending" || next === "correction_pending" ? new Date() : null,
              },
        )
        .where(eq(schema.workItem.id, item.id))
        .returning();
      if (!updated) throw new Error("Work transition failed.");
      return result(updated);
    },
  );
}
export const submitWorkAction = simpleAction("submit");
export const withdrawWorkAction = simpleAction("withdraw");
export const deleteWorkAction = simpleAction("delete");
export const editWorkAction = action<typeof editWorkSchema, WorkPolicy, WorkMutationResult>(
  {
    key: "work.edit",
    module: "work_items",
    policy: (viewer, input, ctx) => policyFor(viewer, ctx, false, input),
    audit: audit("work.edit"),
  },
  editWorkSchema,
  async ({ tx, viewer, policy, input }) => {
    const item = await lockTarget(tx, viewer, policy, input);
    const next = transitionWork(item, "edit");
    if (next === "deleted") throw new Error("Invalid edit transition.");
    await writeContent(tx, item, input.content);
    const [updated] = await tx
      .update(schema.workItem)
      .set({
        title: input.content.title,
        status: next,
        version: item.version + 1,
        submittedAt: next === "pending" ? new Date() : null,
      })
      .where(eq(schema.workItem.id, item.id))
      .returning();
    if (!updated) throw new Error("Work edit failed.");
    return result(updated);
  },
);
const correctionSchema = workTargetSchema.extend({ content: workContentSchema.optional() });
export const requestWorkCorrectionAction = action<
  typeof correctionSchema,
  WorkPolicy,
  WorkMutationResult
>(
  {
    key: "work.request_correction",
    module: "work_items",
    policy: (viewer, input, ctx) => policyFor(viewer, ctx, false, input),
    audit: audit("work.request_correction"),
  },
  correctionSchema,
  async ({ tx, viewer, policy, input }) => {
    const previous = await lockTarget(tx, viewer, policy, input);
    transitionWork(previous, "request_correction");
    const [existing] = await tx
      .select({ id: schema.workItem.id })
      .from(schema.workItem)
      .where(
        and(
          eq(schema.workItem.supersedesId, previous.id),
          isNull(schema.workItem.deletedAt),
          isNull(schema.workItem.archivedAt),
        ),
      );
    if (existing)
      throw new ValidationError(
        "Edit or delete the existing correction before requesting another.",
      );
    const content = input.content ?? (await readContent(tx, previous));
    if (content.kind !== previous.kind)
      throw new ValidationError("A correction cannot change kind.");
    const [item] = await tx
      .insert(schema.workItem)
      .values({
        studentId: previous.studentId,
        campusId: previous.campusId,
        kind: previous.kind,
        title: content.title,
        status: "correction_pending",
        version: previous.version + 1,
        supersedesId: previous.id,
        submittedAt: new Date(),
      })
      .returning();
    if (!item) throw new Error("Work correction insert failed.");
    await writeContent(tx, item, content);
    return result(item);
  },
);
async function approveCorrection(tx: Transaction, item: WorkItemRow): Promise<void> {
  if (!item.supersedesId) return;
  const [previous] = await tx
    .select()
    .from(schema.workItem)
    .where(eq(schema.workItem.id, item.supersedesId))
    .for("update");
  if (
    !previous ||
    previous.status !== "verified" ||
    previous.deletedAt ||
    previous.archivedAt ||
    previous.studentId !== item.studentId ||
    previous.kind !== item.kind
  )
    throw new ValidationError("The original verified item is no longer current.");
  await tx
    .update(schema.workItem)
    .set({ archivedAt: new Date() })
    .where(eq(schema.workItem.id, previous.id));
}
export const reviewWorkAction = action<typeof reviewWorkSchema, WorkPolicy, WorkMutationResult>(
  {
    key: "work.review",
    module: "work_items",
    policy: (viewer, input, ctx) => policyFor(viewer, ctx, true, input),
    audit: audit("work.review"),
  },
  reviewWorkSchema,
  async ({ tx, viewer, policy, input }) => {
    const item = await lockTarget(tx, viewer, policy, input);
    const next = transitionWork(item, input.decision === "verified" ? "approve" : "reject");
    if (next === "deleted" || !viewer.authenticated) throw new Error("Invalid review transition.");
    if (input.decision === "verified") {
      if (
        item.kind === "project" &&
        (input.mentorRating == null ||
          input.liveLinkOk !== true ||
          input.realUsersConfirmed == null)
      )
        throw new ValidationError("Confirm the live link, real-user status and mentor rating.");
      if (item.kind === "certificate" && input.certificateChecked !== true)
        throw new ValidationError("Check the certificate verification URL.");
      if (item.kind === "hackathon") {
        if (!input.level || !input.result)
          throw new ValidationError("Confirm the hackathon level and result.");
        await tx
          .update(schema.hackathonEntry)
          .set({ level: input.level, result: input.result })
          .where(eq(schema.hackathonEntry.workItemId, item.id));
      }
    }
    const [review] = await tx
      .insert(schema.workReview)
      .values({
        workItemId: item.id,
        itemVersion: item.version,
        reviewerUserId: viewer.userId,
        decision: input.decision,
        mentorRating: item.kind === "project" ? input.mentorRating : null,
        liveLinkOk: item.kind === "project" ? input.liveLinkOk : null,
        realUsersConfirmed: item.kind === "project" ? input.realUsersConfirmed : null,
        certificateChecked: item.kind === "certificate" ? input.certificateChecked : null,
        studentReason: input.studentReason,
        privateNote: input.privateNote,
      })
      .returning({ id: schema.workReview.id });
    if (!review) throw new Error("Work review insert failed.");
    if (input.decision === "verified") await approveCorrection(tx, item);
    const [updated] = await tx
      .update(schema.workItem)
      .set({ status: next, verifiedAt: next === "verified" ? new Date() : null })
      .where(eq(schema.workItem.id, item.id))
      .returning();
    if (!updated) throw new Error("Work review failed.");
    await enqueueStudentRecompute(item.studentId, tx);
    const [owner] = await tx
      .select({ userId: schema.student.userId })
      .from(schema.student)
      .where(eq(schema.student.id, item.studentId));
    if (!owner?.userId)
      throw new ValidationError("The student needs an active account to receive a decision.");
    const label = input.decision === "verified" ? "Verified" : "Needs fixing";
    await createNotification(tx, {
      userId: owner.userId,
      kind: item.supersedesId ? "work.correction" : "work.decision",
      eventKey: `work.review:${review.id}`,
      payload: {
        title: `${item.supersedesId ? "Correction" : "Submission"} ${input.decision === "verified" ? "verified" : "needs fixing"}: ${item.title}`,
        message: `${label}.${input.studentReason ? `\n${input.studentReason}` : ""}${item.supersedesId ? (input.decision === "verified" ? "\nThe corrected version replaces the previous verified version." : "\nYour previous verified version remains visible.") : ""}`,
        href: `/app/me/work/${item.id}`,
      },
    });
    return result(updated);
  },
);
