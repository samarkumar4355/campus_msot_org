import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "../authz";
import { auditedRead } from "../authz/read-audit";
import { assertValidScope } from "../dal";
import { defineList, type ListQuery } from "../list";
import {
  opportunityCreateSchema,
  opportunityDeleteSchema,
  opportunityStatusSchema,
  opportunityUpdateSchema,
  type OpportunityFields,
} from "./input";

export * from "./input";
export * from "./student";
export * from "./lifecycle";

type OpportunityRow = typeof schema.opportunity.$inferSelect;
type OpportunityInput = typeof opportunityCreateSchema._output;
interface ManagePolicy {
  readonly scope: Scope;
  readonly campusId: string | null;
}
interface MutationResult {
  readonly id: string;
  readonly campusId: string | null;
  readonly before: unknown;
  readonly after: unknown;
}

function staffCampusId(scope: Scope): string | null {
  assertValidScope(scope);
  if (scope.audience === "super_admin") return null;
  if (scope.audience !== "campus_admin_staff" && scope.audience !== "campus_admin_student")
    throw new ForbiddenError("Staff access required.", "role_forbidden");
  if (scope.campusIds === "all" || scope.campusIds.length !== 1)
    throw new Error("Invalid campus scope.");
  return scope.campusIds[0];
}

async function managePolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  requestedCampusId?: string,
  targets?: { readonly targetCampusIds: readonly string[]; readonly targetsAll: boolean },
): Promise<ManagePolicy> {
  const scope = await ctx.scopeFor(
    "opportunities",
    "write",
    requestedCampusId ? { requestedCampusId } : undefined,
  );
  const campusId = staffCampusId(scope);
  const decision = can(
    viewer,
    campusId ? "opportunities:manage_campus" : "opportunities:manage_global",
    campusId ? { campusId } : {},
  );
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  if (
    campusId &&
    targets &&
    (targets.targetsAll ||
      targets.targetCampusIds.some((id) => id !== campusId) ||
      targets.targetCampusIds.length > 1)
  )
    throw new ForbiddenError(
      "Campus admins may target only their own campus.",
      "campus_scope_mismatch",
    );
  return { scope, campusId };
}

async function validateTargets(
  input: OpportunityInput,
  policy: ManagePolicy,
  db: Executor,
): Promise<readonly string[]> {
  if (policy.campusId) {
    if (
      input.targetsAll ||
      input.targetCampusIds.some((id) => id !== policy.campusId) ||
      input.targetCampusIds.length > 1
    )
      throw new ForbiddenError(
        "Campus admins may target only their own campus.",
        "campus_scope_mismatch",
      );
    return [policy.campusId];
  }
  if (input.targetsAll) {
    if (input.targetCampusIds.length)
      throw new ForbiddenError("All-campus listings cannot also name campuses.", "role_forbidden");
    return [];
  }
  const unique = [...new Set(input.targetCampusIds)];
  if (unique.length === 0)
    throw new ForbiddenError("Select a target campus or all campuses.", "role_forbidden");
  const campuses = await db
    .select({ id: schema.campus.id })
    .from(schema.campus)
    .where(inArray(schema.campus.id, unique));
  if (campuses.length !== unique.length) throw new NotFoundError("Target campus not found.");
  return unique;
}

function columns(fields: OpportunityFields) {
  return {
    ...fields,
    compMin: fields.compMin === null ? null : String(fields.compMin),
    compMax: fields.compMax === null ? null : String(fields.compMax),
  };
}

async function loadManaged(
  id: string,
  policy: ManagePolicy,
  db: Executor,
  lock = false,
): Promise<OpportunityRow> {
  const where = policy.campusId
    ? and(
        eq(schema.opportunity.id, id),
        eq(schema.opportunity.ownerScope, "campus"),
        eq(schema.opportunity.ownerCampusId, policy.campusId),
      )
    : eq(schema.opportunity.id, id);
  const query = db.select().from(schema.opportunity).where(where).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw new NotFoundError("Opportunity not found.");
  return row;
}

const audit = (name: string) => ({
  action: name,
  entityType: "opportunity",
  entityId: ({ result }: { result: MutationResult }) => result.id,
  campusId: ({ result }: { result: MutationResult }) => result.campusId,
  before: ({ result }: { result: MutationResult }) => result.before,
  after: ({ result }: { result: MutationResult }) => result.after,
});

export const createOpportunityAction = action<
  typeof opportunityCreateSchema,
  ManagePolicy,
  MutationResult
>(
  {
    key: "opportunity.create",
    module: "opportunities",
    policy: (viewer, input, ctx) => managePolicy(viewer, ctx, input.campusId, input),
    audit: audit("opportunity.create"),
  },
  opportunityCreateSchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new ForbiddenError();
    const targets = await validateTargets(input, policy, tx);
    const [row] = await tx
      .insert(schema.opportunity)
      .values({
        ...columns(input.fields),
        origin: "manual",
        ownerScope: policy.campusId ? "campus" : "global",
        ownerCampusId: policy.campusId,
        targetsAll: policy.campusId ? false : input.targetsAll,
        createdBy: viewer.userId,
        updatedBy: viewer.userId,
      })
      .returning();
    if (!row) throw new Error("Opportunity insert returned no row.");
    if (targets.length)
      await tx
        .insert(schema.opportunityTargetCampus)
        .values(targets.map((campusId) => ({ opportunityId: row.id, campusId })));
    return {
      id: row.id,
      campusId: policy.campusId,
      before: null,
      after: { ...row, targetCampusIds: targets },
    };
  },
);

export const updateOpportunityAction = action<
  typeof opportunityUpdateSchema,
  ManagePolicy,
  MutationResult
>(
  {
    key: "opportunity.update",
    module: "opportunities",
    policy: (viewer, input, ctx) => managePolicy(viewer, ctx, input.campusId, input),
    audit: audit("opportunity.update"),
  },
  opportunityUpdateSchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new ForbiddenError();
    const before = await loadManaged(input.id, policy, tx, true);
    const targets = await validateTargets(input, policy, tx);
    const [after] = await tx
      .update(schema.opportunity)
      .set({
        ...columns(input.fields),
        targetsAll: policy.campusId ? false : input.targetsAll,
        updatedBy: viewer.userId,
      })
      .where(eq(schema.opportunity.id, input.id))
      .returning();
    if (!after) throw new Error("Opportunity update returned no row.");
    await tx
      .delete(schema.opportunityTargetCampus)
      .where(eq(schema.opportunityTargetCampus.opportunityId, input.id));
    if (targets.length)
      await tx
        .insert(schema.opportunityTargetCampus)
        .values(targets.map((campusId) => ({ opportunityId: input.id, campusId })));
    return {
      id: input.id,
      campusId: policy.campusId,
      before,
      after: { ...after, targetCampusIds: targets },
    };
  },
);

export const setOpportunityStatusAction = action<
  typeof opportunityStatusSchema,
  ManagePolicy,
  MutationResult
>(
  {
    key: "opportunity.status",
    module: "opportunities",
    policy: (viewer, _input, ctx) => managePolicy(viewer, ctx),
    audit: audit("opportunity.status"),
  },
  opportunityStatusSchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new ForbiddenError();
    const before = await loadManaged(input.id, policy, tx, true);
    const [after] = await tx
      .update(schema.opportunity)
      .set({
        publishStatus: input.status,
        needsReview: input.status === "archived" ? false : before.needsReview,
        updatedBy: viewer.userId,
      })
      .where(eq(schema.opportunity.id, input.id))
      .returning();
    if (!after) throw new Error("Opportunity status update returned no row.");
    return { id: input.id, campusId: policy.campusId, before, after };
  },
);

export const deleteOpportunityAction = action<
  typeof opportunityDeleteSchema,
  ManagePolicy,
  MutationResult
>(
  {
    key: "opportunity.delete",
    module: "opportunities",
    policy: (viewer, _input, ctx) => managePolicy(viewer, ctx),
    audit: audit("opportunity.delete"),
  },
  opportunityDeleteSchema,
  async ({ input, policy, tx }) => {
    const before = await loadManaged(input.id, policy, tx, true);
    await tx.delete(schema.opportunity).where(eq(schema.opportunity.id, input.id));
    return { id: input.id, campusId: policy.campusId, before, after: null };
  },
);

function adminVisible(scope: Scope) {
  const campusId = staffCampusId(scope);
  if (!campusId) return undefined;
  return or(
    and(
      eq(schema.opportunity.ownerScope, "campus"),
      eq(schema.opportunity.ownerCampusId, campusId),
    ),
    and(
      eq(schema.opportunity.ownerScope, "global"),
      eq(schema.opportunity.publishStatus, "published"),
      or(
        eq(schema.opportunity.targetsAll, true),
        sql`EXISTS (SELECT 1 FROM opportunity_target_campus otc WHERE otc.opportunity_id = ${schema.opportunity.id} AND otc.campus_id = ${campusId}::uuid)`,
      ),
    ),
  );
}

export const OPPORTUNITY_LIST_FILTERS = {
  category: z.enum(["hackathon", "fellowship", "internship", "job", "other"]),
  status: z.enum(["draft", "published", "archived"]),
  lifecycle: z.enum(["upcoming", "open", "closing_soon", "closed"]),
  campusId: z.uuid(),
  keyword: z.string().trim().min(1).max(160),
  deadlineWithinDays: z.coerce.number().int().min(1).max(365),
};
export const OPPORTUNITY_LIST = defineList({
  sortKeys: ["created", "deadline", "title"] as const,
  defaultSort: { key: "created", dir: "desc" },
  filters: OPPORTUNITY_LIST_FILTERS,
});
export type OpportunityListQuery = ListQuery<
  "created" | "deadline" | "title",
  typeof OPPORTUNITY_LIST_FILTERS
>;

export async function listAdminOpportunityRows(
  scope: Scope,
  query: OpportunityListQuery,
  db: Executor = getDb(),
) {
  const campusId = staffCampusId(scope);
  if (campusId && query.filters.campusId && query.filters.campusId !== campusId)
    throw new ForbiddenError(
      "Requested campus is outside the assigned grant.",
      "campus_scope_mismatch",
    );
  const t = schema.opportunity;
  const requestedCampusId = query.filters.campusId;
  const where = and(
    adminVisible(scope),
    query.filters.deadlineWithinDays !== undefined
      ? sql`${t.deadlineAt} >= now() AND ${t.deadlineAt} <= now() + make_interval(days => ${query.filters.deadlineWithinDays})`
      : undefined,
    query.filters.category ? eq(t.category, query.filters.category) : undefined,
    query.filters.status ? eq(t.publishStatus, query.filters.status) : undefined,
    query.filters.lifecycle ? eq(t.lifecycleStatus, query.filters.lifecycle) : undefined,
    requestedCampusId
      ? or(
          and(eq(t.ownerScope, "campus"), eq(t.ownerCampusId, requestedCampusId)),
          and(
            eq(t.ownerScope, "global"),
            or(
              eq(t.targetsAll, true),
              sql`EXISTS (SELECT 1 FROM opportunity_target_campus target WHERE target.opportunity_id = ${t.id} AND target.campus_id = ${requestedCampusId}::uuid)`,
            ),
          ),
        )
      : undefined,
    query.filters.keyword
      ? sql`(${t.searchVector} @@ websearch_to_tsquery('english', ${query.filters.keyword}) OR ${query.filters.keyword} <% ${t.title} OR ${query.filters.keyword} <% ${t.organiser})`
      : undefined,
  );
  const sorted =
    query.sort.key === "deadline"
      ? t.deadlineAt
      : query.sort.key === "title"
        ? t.title
        : t.createdAt;
  const rows = await db
    .select({
      opportunity: schema.opportunity,
      creator: schema.user.name,
      updater: sql<string>`updater.name`,
    })
    .from(schema.opportunity)
    .innerJoin(schema.user, eq(schema.user.id, schema.opportunity.createdBy))
    .innerJoin(sql`"user" AS updater`, sql`updater.id = ${schema.opportunity.updatedBy}`)
    .where(where)
    .orderBy(query.sort.dir === "desc" ? desc(sorted) : asc(sorted), asc(t.id));
  return rows;
}

export async function listAdminOpportunities(scope: Scope, db: Executor = getDb()) {
  return listAdminOpportunityRows(scope, OPPORTUNITY_LIST.defaults(), db);
}

export async function getAdminOpportunity(scope: Scope, id: string, db: Executor = getDb()) {
  return auditedRead(scope, id, db, async () => {
    const [row] = await db
      .select()
      .from(schema.opportunity)
      .where(and(eq(schema.opportunity.id, id), adminVisible(scope)))
      .limit(1);
    if (!row) throw new NotFoundError("Opportunity not found.");
    const targets = await db
      .select({ campusId: schema.opportunityTargetCampus.campusId })
      .from(schema.opportunityTargetCampus)
      .where(eq(schema.opportunityTargetCampus.opportunityId, id));
    const [creator] = await db
      .select({ name: schema.user.name })
      .from(schema.user)
      .where(eq(schema.user.id, row.createdBy));
    const [updater] = await db
      .select({ name: schema.user.name })
      .from(schema.user)
      .where(eq(schema.user.id, row.updatedBy));
    return {
      ...row,
      targetCampusIds: targets.map((target) => target.campusId),
      creatorName: creator?.name ?? "Unknown",
      updaterName: updater?.name ?? "Unknown",
    };
  });
}

export async function listOpportunityCampuses(scope: Scope, db: Executor = getDb()) {
  staffCampusId(scope);
  return db
    .select({ id: schema.campus.id, name: schema.campus.name })
    .from(schema.campus)
    .where(campusCondition(schema.campus.id, scope.campusIds));
}
