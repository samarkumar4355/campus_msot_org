import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";

import { getDb, schema, type Executor, type ProductReportReason } from "@campus-msot/db";

import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "../authz";
import { findCampusAdminGrant } from "../authz/scope";
import { assertValidScope } from "../dal";
import { createNotification } from "../notifications";
import { enqueueStudentRecompute } from "../scoring/recompute";
import {
  productReportResolveSchema,
  productReportSchema,
  productReviewReplySchema,
  productReviewSaveSchema,
  productReviewTargetSchema,
  productReviewVisibilitySchema,
  productVoteSchema,
} from "./input";

// Votes, reviews and reports on products. Only students vote, review and report, and never on a
// product they own or are a team member of. The owner replies to reviews; the president of the
// owner's campus hides reviews and handles reports. HQ only reads.

const MANAGER_AUDIENCES: readonly string[] = ["campus_admin_staff", "campus_admin_student"];

function managerCampusId(scope: Scope): string | null {
  if (!MANAGER_AUDIENCES.includes(scope.audience) || scope.campusIds === "all") return null;
  return scope.campusIds.length === 1 ? (scope.campusIds[0] ?? null) : null;
}

interface ProductRef {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly status: string;
  readonly ownerStudentId: string;
  readonly ownerUserId: string | null;
  readonly campusId: string;
}

async function loadProduct(db: Executor, where: ReturnType<typeof eq>): Promise<ProductRef> {
  const [row] = await db
    .select({
      id: schema.product.id,
      slug: schema.product.slug,
      name: schema.product.name,
      status: schema.product.status,
      ownerStudentId: schema.product.ownerStudentId,
      ownerUserId: schema.student.userId,
      campusId: schema.student.campusId,
    })
    .from(schema.product)
    .innerJoin(schema.student, eq(schema.student.id, schema.product.ownerStudentId))
    .where(and(where, isNull(schema.product.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError("Product not found.");
  return row;
}

/** A live review, or (for restore) one its author deleted. */
async function loadReview(db: Executor, reviewId: string, state: "live" | "deleted" = "live") {
  const [review] = await db
    .select()
    .from(schema.productReview)
    .where(
      and(
        eq(schema.productReview.id, reviewId),
        state === "live"
          ? isNull(schema.productReview.deletedAt)
          : isNotNull(schema.productReview.deletedAt),
      ),
    )
    .limit(1);
  if (!review) throw new NotFoundError("Review not found.");
  return { review, product: await loadProduct(db, eq(schema.product.id, review.productId)) };
}

async function isTeamMember(db: Executor, productId: string, studentId: string) {
  const [row] = await db
    .select({ id: schema.productMember.id })
    .from(schema.productMember)
    .where(
      and(
        eq(schema.productMember.productId, productId),
        eq(schema.productMember.studentId, studentId),
      ),
    )
    .limit(1);
  return Boolean(row);
}

interface EngagerPolicy {
  readonly studentId: string;
  readonly product: ProductRef;
}

/** A student who is neither the owner nor a team member, on a published product. */
async function engagerPolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  productId: string,
): Promise<EngagerPolicy> {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const decision = can(viewer, "products:engage");
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  const scope = await ctx.scopeFor("profile", "write");
  const studentId = scope.ownStudentId;
  if (!studentId) throw new ForbiddenError("Only students can do this.", "role_forbidden");
  const product = await loadProduct(ctx.db, eq(schema.product.id, productId));
  if (product.status !== "published") throw new NotFoundError("Product not found.");
  if (product.ownerStudentId === studentId || (await isTeamMember(ctx.db, product.id, studentId)))
    throw new ForbiddenError(
      "You can't vote on, review or report your own product.",
      "self_verification_forbidden",
    );
  return { studentId, product };
}

interface ManagerPolicy {
  readonly product: ProductRef;
}

/** The president (campus manager) of the product owner's campus. */
async function managerPolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  product: ProductRef,
): Promise<ManagerPolicy> {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  if (findCampusAdminGrant(viewer)) {
    const scope = await ctx.scopeFor("products", "write");
    if (managerCampusId(scope) === product.campusId) {
      const decision = can(viewer, "products:moderate", { campusId: product.campusId });
      if (decision.allowed) return { product };
    }
  }
  throw new ForbiddenError(
    "Only the president of the owner's campus can do this.",
    "campus_scope_mismatch",
  );
}

interface Result {
  readonly id: string;
  readonly productId: string;
  readonly slug: string;
  readonly campusId: string;
  readonly before: unknown;
  readonly after: unknown;
}

const audit = (name: string, entityType: string) => ({
  action: name,
  entityType,
  entityId: ({ result }: { result: Result }) => result.id,
  campusId: ({ result }: { result: Result }) => result.campusId,
  before: ({ result }: { result: Result }) => result.before,
  after: ({ result }: { result: Result }) => result.after,
});

function result(product: ProductRef, id: string, before: unknown, after: unknown): Result {
  return {
    id,
    productId: product.id,
    slug: product.slug,
    campusId: product.campusId,
    before,
    after,
  };
}

// ── Votes ──────────────────────────────────────────────────────────────────────────────────────

export const voteProductAction = action<typeof productVoteSchema, EngagerPolicy, Result>(
  {
    key: "product.vote",
    module: "products",
    policy: (viewer, input, ctx) => engagerPolicy(viewer, ctx, input.id),
    audit: audit("product.vote", "product_vote"),
  },
  productVoteSchema,
  async ({ input, policy, tx }) => {
    const where = and(
      eq(schema.productVote.productId, policy.product.id),
      eq(schema.productVote.studentId, policy.studentId),
    );
    const [before] = await tx.select().from(schema.productVote).where(where).for("update");
    if (input.value === 0) {
      if (before) await tx.delete(schema.productVote).where(eq(schema.productVote.id, before.id));
      return result(policy.product, before?.id ?? policy.product.id, before ?? null, null);
    }
    const [row] = before
      ? await tx
          .update(schema.productVote)
          .set({ value: input.value })
          .where(eq(schema.productVote.id, before.id))
          .returning()
      : await tx
          .insert(schema.productVote)
          .values({ productId: policy.product.id, studentId: policy.studentId, value: input.value })
          .returning();
    if (!row) throw new Error("Vote write returned no row.");
    return result(policy.product, row.id, before ?? null, row);
  },
);

// ── Reviews ────────────────────────────────────────────────────────────────────────────────────

/** Create or edit the viewer's own review. The owner is notified of a new review. */
export const saveReviewAction = action<typeof productReviewSaveSchema, EngagerPolicy, Result>(
  {
    key: "product.review_save",
    module: "products",
    policy: (viewer, input, ctx) => engagerPolicy(viewer, ctx, input.id),
    audit: audit("product.review_save", "product_review"),
  },
  productReviewSaveSchema,
  async ({ input, policy, tx }) => {
    const { product } = policy;
    const [before] = await tx
      .select()
      .from(schema.productReview)
      .where(
        and(
          eq(schema.productReview.productId, product.id),
          eq(schema.productReview.studentId, policy.studentId),
        ),
      )
      .for("update");
    // A review its author deleted comes back as a fresh one: the old reply no longer fits it.
    const values = before?.deletedAt
      ? { rating: input.rating, body: input.body, deletedAt: null, reply: null, repliedAt: null }
      : { rating: input.rating, body: input.body };
    const [row] = before
      ? await tx
          .update(schema.productReview)
          .set(values)
          .where(eq(schema.productReview.id, before.id))
          .returning()
      : await tx
          .insert(schema.productReview)
          .values({ ...values, productId: product.id, studentId: policy.studentId })
          .returning();
    if (!row) throw new Error("Review write returned no row.");
    if (!before && product.ownerUserId)
      await createNotification(tx, {
        userId: product.ownerUserId,
        kind: "product.review",
        eventKey: `product.review:${row.id}`,
        payload: {
          title: "New review on your product",
          message: `${product.name} got a ${row.rating}-star review.`,
          href: `/app/products/${product.slug}`,
        },
      });
    await enqueueStudentRecompute(product.ownerStudentId, tx);
    return result(product, row.id, before ?? null, row);
  },
);

/** A student acting on their own review (delete, restore). */
async function ownReviewPolicy(
  viewer: Viewer,
  _input: unknown,
  ctx: PolicyEvalContext,
): Promise<{ readonly studentId: string }> {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const decision = can(viewer, "products:engage");
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  const scope = await ctx.scopeFor("profile", "write");
  if (!scope.ownStudentId) throw new ForbiddenError("Only students can do this.", "role_forbidden");
  return { studentId: scope.ownStudentId };
}

export const deleteReviewAction = action<
  typeof productReviewTargetSchema,
  { readonly studentId: string },
  Result
>(
  {
    key: "product.review_delete",
    module: "products",
    policy: ownReviewPolicy,
    audit: audit("product.review_delete", "product_review"),
  },
  productReviewTargetSchema,
  async ({ input, policy, tx }) => {
    const { review, product } = await loadReview(tx, input.reviewId);
    if (review.studentId !== policy.studentId)
      throw new ForbiddenError("You can only delete your own review.", "ownership_mismatch");
    const [row] = await tx
      .update(schema.productReview)
      .set({ deletedAt: new Date() })
      .where(eq(schema.productReview.id, review.id))
      .returning();
    await enqueueStudentRecompute(product.ownerStudentId, tx);
    return result(product, review.id, review, row ?? null);
  },
);

/** Undo a review delete (own review only). */
export const restoreReviewAction = action<
  typeof productReviewTargetSchema,
  { readonly studentId: string },
  Result
>(
  {
    key: "product.review_restore",
    module: "products",
    policy: ownReviewPolicy,
    audit: audit("product.review_restore", "product_review"),
  },
  productReviewTargetSchema,
  async ({ input, policy, tx }) => {
    const { review, product } = await loadReview(tx, input.reviewId, "deleted");
    if (review.studentId !== policy.studentId)
      throw new ForbiddenError("You can only restore your own review.", "ownership_mismatch");
    const [row] = await tx
      .update(schema.productReview)
      .set({ deletedAt: null })
      .where(eq(schema.productReview.id, review.id))
      .returning();
    await enqueueStudentRecompute(product.ownerStudentId, tx);
    return result(product, review.id, review, row ?? null);
  },
);

/** The owner's single (editable) reply. The reviewer is notified of the first reply. */
export const replyReviewAction = action<
  typeof productReviewReplySchema,
  { readonly studentId: string },
  Result
>(
  {
    key: "product.review_reply",
    module: "products",
    policy: async (viewer, _input, ctx) => {
      if (!viewer.authenticated) throw new UnauthenticatedError();
      const decision = can(viewer, "products:mutate_own");
      if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
      const scope = await ctx.scopeFor("profile", "write");
      if (!scope.ownStudentId)
        throw new ForbiddenError("Only the product owner can reply.", "ownership_mismatch");
      return { studentId: scope.ownStudentId };
    },
    audit: audit("product.review_reply", "product_review"),
  },
  productReviewReplySchema,
  async ({ input, policy, tx }) => {
    const { review: before, product } = await loadReview(tx, input.reviewId);
    if (product.ownerStudentId !== policy.studentId)
      throw new ForbiddenError("Only the product owner can reply.", "ownership_mismatch");
    const [row] = await tx
      .update(schema.productReview)
      .set({ reply: input.reply, repliedAt: before.repliedAt ?? new Date() })
      .where(eq(schema.productReview.id, before.id))
      .returning();
    if (!row) throw new Error("Reply write returned no row.");
    if (!before.reply) {
      const [reviewer] = await tx
        .select({ userId: schema.student.userId })
        .from(schema.student)
        .where(eq(schema.student.id, before.studentId));
      if (reviewer?.userId)
        await createNotification(tx, {
          userId: reviewer.userId,
          kind: "product.review_reply",
          eventKey: `product.review_reply:${row.id}`,
          payload: {
            title: "The owner replied to your review",
            message: `The team behind ${product.name} replied to your review.`,
            href: `/app/products/${product.slug}`,
          },
        });
    }
    return result(product, row.id, before, row);
  },
);

export const setReviewVisibilityAction = action<
  typeof productReviewVisibilitySchema,
  ManagerPolicy,
  Result
>(
  {
    key: "product.review_visibility",
    module: "products",
    policy: async (viewer, input, ctx) =>
      managerPolicy(viewer, ctx, (await loadReview(ctx.db, input.reviewId)).product),
    audit: audit("product.review_visibility", "product_review"),
  },
  productReviewVisibilitySchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new UnauthenticatedError();
    const { review: before, product } = await loadReview(tx, input.reviewId);
    if (product.id !== policy.product.id) throw new NotFoundError("Review not found.");
    const [row] = await tx
      .update(schema.productReview)
      .set(
        input.hidden
          ? { hiddenAt: new Date(), hiddenBy: viewer.userId }
          : { hiddenAt: null, hiddenBy: null },
      )
      .where(eq(schema.productReview.id, before.id))
      .returning();
    if (!row) throw new Error("Review update returned no row.");
    return result(product, row.id, before, row);
  },
);

// ── Reports ────────────────────────────────────────────────────────────────────────────────────

export const reportProductAction = action<typeof productReportSchema, EngagerPolicy, Result>(
  {
    key: "product.report",
    module: "products",
    policy: (viewer, input, ctx) => engagerPolicy(viewer, ctx, input.id),
    audit: audit("product.report", "product_report"),
  },
  productReportSchema,
  async ({ input, policy, tx }) => {
    const reviewId = input.reviewId ?? null;
    if (reviewId) {
      const [review] = await tx
        .select({ id: schema.productReview.id })
        .from(schema.productReview)
        .where(
          and(
            eq(schema.productReview.id, reviewId),
            eq(schema.productReview.productId, policy.product.id),
            isNull(schema.productReview.deletedAt),
          ),
        );
      if (!review) throw new NotFoundError("Review not found.");
    }
    const [row] = await tx
      .insert(schema.productReport)
      .values({
        productId: policy.product.id,
        reviewId,
        reporterStudentId: policy.studentId,
        reason: input.reason,
        note: input.note,
      })
      .returning();
    if (!row) throw new Error("Report insert returned no row.");
    return result(policy.product, row.id, null, row);
  },
);

/** Hide the reported product or review, or dismiss the report. Closes every open report on it. */
export const resolveReportAction = action<typeof productReportResolveSchema, ManagerPolicy, Result>(
  {
    key: "product.report_resolve",
    module: "products",
    policy: async (viewer, input, ctx) => {
      const [report] = await ctx.db
        .select({ productId: schema.productReport.productId })
        .from(schema.productReport)
        .where(eq(schema.productReport.id, input.reportId));
      if (!report) throw new NotFoundError("Report not found.");
      return managerPolicy(
        viewer,
        ctx,
        await loadProduct(ctx.db, eq(schema.product.id, report.productId)),
      );
    },
    audit: audit("product.report_resolve", "product_report"),
  },
  productReportResolveSchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new UnauthenticatedError();
    const [before] = await tx
      .select()
      .from(schema.productReport)
      .where(
        and(
          eq(schema.productReport.id, input.reportId),
          eq(schema.productReport.productId, policy.product.id),
          isNull(schema.productReport.resolvedAt),
        ),
      )
      .for("update");
    if (!before) throw new NotFoundError("Report not found or already handled.");
    const now = new Date();
    if (input.resolution === "hidden") {
      if (before.reviewId)
        await tx
          .update(schema.productReview)
          .set({ hiddenAt: now, hiddenBy: viewer.userId })
          .where(eq(schema.productReview.id, before.reviewId));
      else
        await tx
          .update(schema.product)
          .set({ status: "hidden", hiddenAt: now, hiddenBy: viewer.userId })
          .where(eq(schema.product.id, before.productId));
    }
    const sameTarget = before.reviewId
      ? eq(schema.productReport.reviewId, before.reviewId)
      : and(
          eq(schema.productReport.productId, before.productId),
          isNull(schema.productReport.reviewId),
        );
    const closeAll = input.resolution === "hidden";
    await tx
      .update(schema.productReport)
      .set({ resolvedAt: now, resolvedBy: viewer.userId, resolution: input.resolution })
      .where(
        and(
          isNull(schema.productReport.resolvedAt),
          closeAll ? sameTarget : eq(schema.productReport.id, before.id),
        ),
      );
    return result(policy.product, before.id, before, { resolution: input.resolution });
  },
);

// ── Reads ──────────────────────────────────────────────────────────────────────────────────────

export interface ProductReviewView {
  readonly id: string;
  readonly studentId: string;
  readonly reviewerName: string;
  readonly reviewerSlug: string | null;
  readonly rating: number;
  readonly body: string;
  readonly reply: string | null;
  readonly hidden: boolean;
  readonly createdAt: Date;
}

export interface ProductEngagement {
  readonly upVotes: number;
  readonly downVotes: number;
  readonly myVote: -1 | 0 | 1;
  readonly reviews: readonly ProductReviewView[];
}

/**
 * Votes and reviews for one product. Hidden reviews are shown (marked) only to HQ and the
 * president of the owner's campus; everyone else, the reviewer included, no longer sees them.
 */
export async function getProductEngagement(
  scope: Scope,
  product: { readonly id: string; readonly campusId: string },
  db: Executor = getDb(),
): Promise<ProductEngagement> {
  assertValidScope(scope);
  const seesHidden =
    scope.audience === "super_admin" || managerCampusId(scope) === product.campusId;
  const [votes, mine, reviews] = await Promise.all([
    db
      .select({ value: schema.productVote.value, n: sql<number>`count(*)::int` })
      .from(schema.productVote)
      .where(eq(schema.productVote.productId, product.id))
      .groupBy(schema.productVote.value),
    scope.ownStudentId
      ? db
          .select({ value: schema.productVote.value })
          .from(schema.productVote)
          .where(
            and(
              eq(schema.productVote.productId, product.id),
              eq(schema.productVote.studentId, scope.ownStudentId),
            ),
          )
      : Promise.resolve([]),
    db
      .select({
        id: schema.productReview.id,
        studentId: schema.productReview.studentId,
        reviewerName: schema.student.fullName,
        reviewerSlug: schema.studentProfile.profileSlug,
        rating: schema.productReview.rating,
        body: schema.productReview.body,
        reply: schema.productReview.reply,
        hiddenAt: schema.productReview.hiddenAt,
        createdAt: schema.productReview.createdAt,
      })
      .from(schema.productReview)
      .innerJoin(schema.student, eq(schema.student.id, schema.productReview.studentId))
      .leftJoin(schema.studentProfile, eq(schema.studentProfile.studentId, schema.student.id))
      .where(
        and(
          eq(schema.productReview.productId, product.id),
          isNull(schema.productReview.deletedAt),
          seesHidden ? undefined : isNull(schema.productReview.hiddenAt),
        ),
      )
      .orderBy(desc(schema.productReview.createdAt)),
  ]);
  const count = (value: number) => votes.find((v) => v.value === value)?.n ?? 0;
  const myVote = mine[0]?.value;
  return {
    upVotes: count(1),
    downVotes: count(-1),
    myVote: myVote === 1 || myVote === -1 ? myVote : 0,
    reviews: reviews.map(({ hiddenAt, ...review }) => ({ ...review, hidden: hiddenAt !== null })),
  };
}

/** Whether the viewer may vote on, review or report this product (the actions re-check). */
export function canEngage(
  viewer: Viewer,
  scope: Scope,
  product: {
    readonly ownerStudentId: string;
    readonly status: string;
    readonly members: readonly { readonly studentId: string }[];
  },
): boolean {
  const own = scope.ownStudentId;
  return Boolean(
    own &&
    product.status === "published" &&
    own !== product.ownerStudentId &&
    !product.members.some((m) => m.studentId === own) &&
    can(viewer, "products:engage").allowed,
  );
}

export interface OpenProductReport {
  readonly id: string;
  readonly productId: string;
  readonly productName: string;
  readonly reviewId: string | null;
  readonly reviewBody: string | null;
  readonly reason: ProductReportReason;
  readonly note: string | null;
  readonly createdAt: Date;
}

/** Open reports on products whose owner is on the president's campus. */
export async function listOpenProductReports(
  scope: Scope,
  db: Executor = getDb(),
): Promise<readonly OpenProductReport[]> {
  assertValidScope(scope);
  const campusId = managerCampusId(scope);
  if (!campusId) throw new ForbiddenError("Only a campus president can see reports.");
  const rows = await db
    .select({
      id: schema.productReport.id,
      productId: schema.productReport.productId,
      productName: schema.product.name,
      reviewId: schema.productReport.reviewId,
      reason: schema.productReport.reason,
      note: schema.productReport.note,
      createdAt: schema.productReport.createdAt,
      reviewBody: schema.productReview.body,
    })
    .from(schema.productReport)
    .innerJoin(schema.product, eq(schema.product.id, schema.productReport.productId))
    .innerJoin(schema.student, eq(schema.student.id, schema.product.ownerStudentId))
    .leftJoin(schema.productReview, eq(schema.productReview.id, schema.productReport.reviewId))
    .where(
      and(
        isNull(schema.productReport.resolvedAt),
        isNull(schema.product.deletedAt),
        // A report about a review its author deleted waits until the review is restored.
        isNull(schema.productReview.deletedAt),
        eq(schema.student.campusId, campusId),
      ),
    )
    .orderBy(asc(schema.productReport.createdAt))
    .limit(200);
  return rows;
}
