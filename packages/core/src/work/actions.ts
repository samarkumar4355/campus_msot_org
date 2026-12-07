import { and, eq, isNull, sql } from "drizzle-orm";

import { schema, type Executor } from "@campus-msot/db";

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
import { enqueueStudentRecompute } from "../scoring/recompute";
import {
  editWorkSchema,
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
      const now = new Date();
      const [updated] = await tx
        .update(schema.workItem)
        .set(
          next === "deleted"
            ? { deletedAt: now }
            : {
                status: next,
                submittedAt: next === "verified" ? now : null,
                verifiedAt: next === "verified" ? now : null,
              },
        )
        .where(eq(schema.workItem.id, item.id))
        .returning();
      if (!updated) throw new Error("Work transition failed.");
      // Submitted work counts straight away, so readiness updates on every change.
      await enqueueStudentRecompute(item.studentId, tx);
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
        submittedAt: next === "verified" ? new Date() : null,
        verifiedAt: next === "verified" ? new Date() : null,
      })
      .where(eq(schema.workItem.id, item.id))
      .returning();
    if (!updated) throw new Error("Work edit failed.");
    if (next === "verified") await enqueueStudentRecompute(item.studentId, tx);
    return result(updated);
  },
);
