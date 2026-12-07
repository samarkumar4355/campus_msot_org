import { randomInt } from "node:crypto";

import {
  and,
  arrayContains,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import {
  getDb,
  newId,
  schema,
  type Executor,
  type ProductCategory,
  type ProductStage,
  type ProductStatus,
} from "@campus-msot/db";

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
import { findCampusAdminGrant } from "../authz/scope";
import { assertValidScope } from "../dal";
import { enqueueStudentRecompute } from "../scoring/recompute";
import { removeFiles, signedFileUrl, uploadFile } from "../storage";
import {
  PRODUCT_LIMITS,
  productCreateSchema,
  productImageRemoveSchema,
  productImageSchema,
  productTargetSchema,
  productUpdateSchema,
  productVisibilitySchema,
  type ProductFields,
  type ProductImageType,
} from "./input";

export * from "./input";
export * from "./engagement";
export type { ProductCategory, ProductStage, ProductStatus } from "@campus-msot/db";

// Products: what students built, shown to every signed-in member across campuses. Published on
// save (no approval). The owner student edits their product; the president of the owner's current
// campus (the campus manager account) can edit, hide or delete it. HQ is view-only.

/** Private Supabase Storage bucket for logos and screenshots (docs/setup/supabase.md). */
export const PRODUCT_MEDIA_BUCKET = "product-media";

const MANAGER_AUDIENCES: readonly string[] = ["campus_admin_staff", "campus_admin_student"];

// ── Reads ──────────────────────────────────────────────────────────────────────────────────────

export interface ProductCard {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly tagline: string;
  readonly category: ProductCategory;
  readonly stage: ProductStage;
  readonly techTags: readonly string[];
  readonly logoPath: string | null;
  readonly status: ProductStatus;
  readonly ownerStudentId: string;
  readonly ownerName: string;
  readonly ownerSlug: string | null;
  readonly campusId: string;
  readonly campusName: string;
  readonly createdAt: Date;
  /** Upvotes minus downvotes. */
  readonly score: number;
  /** Visible reviews (not hidden by a president) and their average rating. */
  readonly reviewCount: number;
  readonly averageRating: number | null;
}

export interface ProductScreenshot {
  readonly id: string;
  readonly path: string;
  readonly position: number;
}

export interface ProductMemberView {
  readonly studentId: string;
  readonly name: string;
  readonly profileSlug: string | null;
  readonly role: string;
}

export interface ProductDetail extends ProductCard {
  readonly description: string;
  readonly liveUrl: string | null;
  readonly repoUrl: string | null;
  readonly demoUrl: string | null;
  readonly sourceWorkItemId: string | null;
  readonly hiddenByOwner: boolean;
  readonly screenshots: readonly ProductScreenshot[];
  readonly members: readonly ProductMemberView[];
}

export interface ProductFilters {
  readonly q?: string;
  readonly campusId?: string;
  readonly category?: ProductCategory;
  readonly stage?: ProductStage;
  readonly tag?: string;
  /** Only the viewer's own products. */
  readonly mine?: boolean;
  readonly sort?: ProductSort;
}

export const PRODUCT_SORTS = ["newest", "top", "reviewed"] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

const scoreSql =
  sql<number>`(select coalesce(sum(${schema.productVote.value}), 0) from ${schema.productVote} where ${schema.productVote.productId} = ${schema.product.id})`.mapWith(
    Number,
  );
const reviewCountSql =
  sql<number>`(select count(*) from ${schema.productReview} where ${schema.productReview.productId} = ${schema.product.id} and ${schema.productReview.hiddenAt} is null and ${schema.productReview.deletedAt} is null)`.mapWith(
    Number,
  );
const averageRatingSql = sql<
  number | null
>`(select round(avg(${schema.productReview.rating}), 1) from ${schema.productReview} where ${schema.productReview.productId} = ${schema.product.id} and ${schema.productReview.hiddenAt} is null and ${schema.productReview.deletedAt} is null)`.mapWith(
  (value: string | null) => (value === null ? null : Number(value)),
);

const cardColumns = {
  id: schema.product.id,
  slug: schema.product.slug,
  name: schema.product.name,
  tagline: schema.product.tagline,
  category: schema.product.category,
  stage: schema.product.stage,
  techTags: schema.product.techTags,
  logoPath: schema.product.logoPath,
  status: schema.product.status,
  ownerStudentId: schema.product.ownerStudentId,
  ownerName: schema.student.fullName,
  ownerSlug: schema.studentProfile.profileSlug,
  campusId: schema.student.campusId,
  campusName: schema.campus.name,
  createdAt: schema.product.createdAt,
  score: scoreSql,
  reviewCount: reviewCountSql,
  averageRating: averageRatingSql,
};

function assertReadScope(scope: Scope): void {
  assertValidScope(scope);
  if (scope.audience === "anonymous")
    throw new ForbiddenError("Sign in to see products.", "role_forbidden");
}

function managerCampusId(scope: Scope): string | null {
  if (!MANAGER_AUDIENCES.includes(scope.audience) || scope.campusIds === "all") return null;
  return scope.campusIds.length === 1 ? (scope.campusIds[0] ?? null) : null;
}

/** Hidden products stay visible to their owner, their campus's president and HQ. */
function visibleCondition(scope: Scope): SQL | undefined {
  if (scope.audience === "super_admin") return undefined;
  const published = eq(schema.product.status, "published");
  const campusId = managerCampusId(scope);
  if (campusId) return or(published, eq(schema.student.campusId, campusId));
  if (scope.ownStudentId)
    return or(published, eq(schema.product.ownerStudentId, scope.ownStudentId));
  return published;
}

function escapeIlikePattern(raw: string): string {
  return raw.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function baseQuery(db: Executor) {
  return db
    .select(cardColumns)
    .from(schema.product)
    .innerJoin(schema.student, eq(schema.student.id, schema.product.ownerStudentId))
    .innerJoin(schema.campus, eq(schema.campus.id, schema.student.campusId))
    .leftJoin(schema.studentProfile, eq(schema.studentProfile.studentId, schema.student.id));
}

/** Every campus's products: newest first, by score ("top") or by review count. */
export async function listProducts(
  scope: Scope,
  filters: ProductFilters = {},
  db: Executor = getDb(),
): Promise<readonly ProductCard[]> {
  assertReadScope(scope);
  const q = filters.q?.trim();
  const pattern = q ? `%${escapeIlikePattern(q)}%` : null;
  const tag = filters.tag?.trim();
  return baseQuery(db)
    .where(
      and(
        isNull(schema.product.deletedAt),
        visibleCondition(scope),
        pattern
          ? or(ilike(schema.product.name, pattern), ilike(schema.product.tagline, pattern))
          : undefined,
        filters.campusId ? eq(schema.student.campusId, filters.campusId) : undefined,
        filters.category ? eq(schema.product.category, filters.category) : undefined,
        filters.stage ? eq(schema.product.stage, filters.stage) : undefined,
        tag ? arrayContains(schema.product.techTags, [tag]) : undefined,
        filters.mine
          ? scope.ownStudentId
            ? eq(schema.product.ownerStudentId, scope.ownStudentId)
            : sql`false`
          : undefined,
      ),
    )
    .orderBy(
      ...(filters.sort === "top"
        ? [desc(scoreSql)]
        : filters.sort === "reviewed"
          ? [desc(reviewCountSql)]
          : []),
      desc(schema.product.createdAt),
    )
    .limit(100);
}

async function loadDetail(scope: Scope, where: SQL, db: Executor): Promise<ProductDetail> {
  assertReadScope(scope);
  const [row] = await db
    .select({
      ...cardColumns,
      description: schema.product.description,
      liveUrl: schema.product.liveUrl,
      repoUrl: schema.product.repoUrl,
      demoUrl: schema.product.demoUrl,
      sourceWorkItemId: schema.product.sourceWorkItemId,
      hiddenBy: schema.product.hiddenBy,
      ownerUserId: schema.student.userId,
    })
    .from(schema.product)
    .innerJoin(schema.student, eq(schema.student.id, schema.product.ownerStudentId))
    .innerJoin(schema.campus, eq(schema.campus.id, schema.student.campusId))
    .leftJoin(schema.studentProfile, eq(schema.studentProfile.studentId, schema.student.id))
    .where(and(where, isNull(schema.product.deletedAt), visibleCondition(scope)))
    .limit(1);
  if (!row) throw new NotFoundError("Product not found.");
  const [screenshots, members] = await Promise.all([
    db
      .select({
        id: schema.productScreenshot.id,
        path: schema.productScreenshot.path,
        position: schema.productScreenshot.position,
      })
      .from(schema.productScreenshot)
      .where(eq(schema.productScreenshot.productId, row.id))
      .orderBy(asc(schema.productScreenshot.position)),
    db
      .select({
        studentId: schema.productMember.studentId,
        name: schema.student.fullName,
        profileSlug: schema.studentProfile.profileSlug,
        role: schema.productMember.role,
      })
      .from(schema.productMember)
      .innerJoin(schema.student, eq(schema.student.id, schema.productMember.studentId))
      .leftJoin(schema.studentProfile, eq(schema.studentProfile.studentId, schema.student.id))
      .where(eq(schema.productMember.productId, row.id))
      .orderBy(asc(schema.productMember.createdAt)),
  ]);
  const { hiddenBy, ownerUserId, ...detail } = row;
  return {
    ...detail,
    hiddenByOwner: hiddenBy !== null && hiddenBy === ownerUserId,
    screenshots,
    members,
  };
}

export function getProductBySlug(
  scope: Scope,
  slug: string,
  db: Executor = getDb(),
): Promise<ProductDetail> {
  return loadDetail(scope, eq(schema.product.slug, slug), db);
}

export function getProductById(
  scope: Scope,
  id: string,
  db: Executor = getDb(),
): Promise<ProductDetail> {
  return loadDetail(scope, eq(schema.product.id, id), db);
}

export interface ProductAccess {
  readonly isOwner: boolean;
  readonly isManager: boolean;
}

/** What the viewer may do with a product, for showing edit controls. Actions re-check. */
export function productAccess(viewer: Viewer, scope: Scope, product: ProductCard): ProductAccess {
  const isOwner =
    viewer.authenticated &&
    scope.ownStudentId === product.ownerStudentId &&
    can(viewer, "products:mutate_own", { studentId: product.ownerStudentId }).allowed;
  const isManager =
    managerCampusId(scope) === product.campusId &&
    can(viewer, "products:moderate", { campusId: product.campusId }).allowed;
  return { isOwner, isManager };
}

export interface ProjectPrefill {
  readonly workItemId: string;
  readonly existingProductSlug: string | null;
  readonly fields: Omit<ProductFields, "members" | "category" | "stage">;
}

/** Prefill a new product from one of the viewer's own projects. */
export async function getProjectPrefill(
  scope: Scope,
  workItemId: string,
  db: Executor = getDb(),
): Promise<ProjectPrefill> {
  assertValidScope(scope);
  if (!scope.ownStudentId) throw new NotFoundError("Project not found.");
  const [row] = await db
    .select({
      id: schema.workItem.id,
      title: schema.workItem.title,
      shortDesc: schema.project.shortDesc,
      longDesc: schema.project.longDesc,
      techTags: schema.project.techTags,
      liveUrl: schema.project.liveUrl,
      repoUrl: schema.project.repoUrl,
      demoUrl: schema.project.demoVideoUrl,
    })
    .from(schema.workItem)
    .innerJoin(schema.project, eq(schema.project.workItemId, schema.workItem.id))
    .where(
      and(
        eq(schema.workItem.id, workItemId),
        eq(schema.workItem.studentId, scope.ownStudentId),
        eq(schema.workItem.kind, "project"),
        isNull(schema.workItem.deletedAt),
        isNull(schema.workItem.archivedAt),
      ),
    )
    .limit(1);
  if (!row) throw new NotFoundError("Project not found.");
  const [existing] = await db
    .select({ slug: schema.product.slug })
    .from(schema.product)
    .where(and(eq(schema.product.sourceWorkItemId, row.id), isNull(schema.product.deletedAt)))
    .limit(1);
  return {
    workItemId: row.id,
    existingProductSlug: existing?.slug ?? null,
    fields: {
      name: row.title.slice(0, 60),
      tagline: row.shortDesc.slice(0, 120),
      description: row.longDesc,
      techTags: row.techTags.slice(0, PRODUCT_LIMITS.techTags),
      liveUrl: row.liveUrl,
      repoUrl: row.repoUrl,
      demoUrl: row.demoUrl,
    },
  };
}

// ── Mutations ──────────────────────────────────────────────────────────────────────────────────

interface OwnerPolicy {
  readonly studentId: string;
  readonly campusId: string;
}
interface EditorPolicy {
  readonly role: "owner" | "manager";
  readonly productId: string;
  readonly campusId: string;
}
interface MutationResult {
  readonly id: string;
  readonly slug: string;
  readonly campusId: string;
  readonly before: unknown;
  readonly after: unknown;
}
export interface ProductImageResult extends MutationResult {
  /** Replaced or removed objects; delete them with {@link removeProductFiles} after commit. */
  readonly removedPaths: readonly string[];
}

const audit = (name: string) => ({
  action: name,
  entityType: "product",
  entityId: ({ result }: { result: MutationResult }) => result.id,
  campusId: ({ result }: { result: MutationResult }) => result.campusId,
  before: ({ result }: { result: MutationResult }) => result.before,
  after: ({ result }: { result: MutationResult }) => result.after,
});

async function ownerPolicy(viewer: Viewer, ctx: PolicyEvalContext): Promise<OwnerPolicy> {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const decision = can(viewer, "products:mutate_own");
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  // An admin who is also a student creates products as that student (like their own work).
  const scope = await ctx.scopeFor("profile", "write");
  const campusId = scope.campusIds === "all" ? undefined : scope.campusIds[0];
  if (!scope.ownStudentId || !campusId)
    throw new ForbiddenError("Only students can add products.", "role_forbidden");
  return { studentId: scope.ownStudentId, campusId };
}

/** Most actions work on live products; restore works on deleted ones. */
type ProductState = "live" | "deleted";

const inState = (state: ProductState) =>
  state === "live" ? isNull(schema.product.deletedAt) : isNotNull(schema.product.deletedAt);

async function productOwnerRow(db: Executor, id: string, state: ProductState) {
  const [row] = await db
    .select({
      id: schema.product.id,
      ownerStudentId: schema.product.ownerStudentId,
      campusId: schema.student.campusId,
    })
    .from(schema.product)
    .innerJoin(schema.student, eq(schema.student.id, schema.product.ownerStudentId))
    .where(and(eq(schema.product.id, id), inState(state)))
    .limit(1);
  return row;
}

async function editorPolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  productId: string,
  state: ProductState = "live",
): Promise<EditorPolicy> {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const row = await productOwnerRow(ctx.db, productId, state);
  if (!row) throw new NotFoundError("Product not found.");
  if (viewer.student?.id === row.ownerStudentId) {
    const decision = can(viewer, "products:mutate_own", {
      studentId: row.ownerStudentId,
      campusId: row.campusId,
    });
    if (decision.allowed) return { role: "owner", productId: row.id, campusId: row.campusId };
  }
  if (findCampusAdminGrant(viewer)) {
    const scope = await ctx.scopeFor("products", "write");
    if (managerCampusId(scope) === row.campusId) {
      const decision = can(viewer, "products:moderate", { campusId: row.campusId });
      if (decision.allowed) return { role: "manager", productId: row.id, campusId: row.campusId };
    }
  }
  throw new ForbiddenError(
    "Only the owner or their campus president can change this product.",
    "ownership_mismatch",
  );
}

/** Lock the product and re-check that the policy still applies (the owner may have moved). */
async function lockProduct(policy: EditorPolicy, tx: Executor, state: ProductState = "live") {
  const [row] = await tx
    .select()
    .from(schema.product)
    .where(and(eq(schema.product.id, policy.productId), inState(state)))
    .for("update");
  if (!row) throw new NotFoundError("Product not found.");
  const [owner] = await tx
    .select({ campusId: schema.student.campusId, userId: schema.student.userId })
    .from(schema.student)
    .where(eq(schema.student.id, row.ownerStudentId));
  if (!owner || owner.campusId !== policy.campusId) throw new NotFoundError("Product not found.");
  return { row, ownerUserId: owner.userId };
}

const SLUG_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

function slugFor(name: string): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .match(/[a-z0-9]+/g)
      ?.join("-")
      .slice(0, 50)
      .replace(/-+$/, "") || "product";
  let suffix = "";
  for (let i = 0; i < 4; i++) suffix += SLUG_ALPHABET[randomInt(0, SLUG_ALPHABET.length)];
  return `${base}-${suffix}`;
}

async function freeSlug(name: string, tx: Executor): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = slugFor(name);
    const [taken] = await tx
      .select({ id: schema.product.id })
      .from(schema.product)
      .where(eq(schema.product.slug, slug))
      .limit(1);
    if (!taken) return slug;
  }
  throw new Error("Could not find a free product slug.");
}

/** Resolve member profile links to active students (the owner is credited already). */
async function resolveMembers(
  members: ProductFields["members"],
  ownerStudentId: string,
  tx: Executor,
): Promise<{ studentId: string; role: string }[]> {
  if (members.length === 0) return [];
  const slugs = [...new Set(members.map((m) => m.profileSlug))];
  const rows = await tx
    .select({ slug: schema.studentProfile.profileSlug, studentId: schema.student.id })
    .from(schema.studentProfile)
    .innerJoin(schema.student, eq(schema.student.id, schema.studentProfile.studentId))
    .where(
      and(inArray(schema.studentProfile.profileSlug, slugs), eq(schema.student.status, "active")),
    );
  const bySlug = new Map(rows.map((r) => [r.slug, r.studentId]));
  const missing = slugs.filter((s) => !bySlug.has(s));
  if (missing.length > 0)
    throw new ValidationError("Some team members were not found.", [
      {
        path: "members",
        message: `No active student has the profile link: ${missing.join(", ")}.`,
      },
    ]);
  const seen = new Set<string>([ownerStudentId]);
  const result: { studentId: string; role: string }[] = [];
  for (const m of members) {
    const studentId = bySlug.get(m.profileSlug)!;
    if (seen.has(studentId)) continue;
    seen.add(studentId);
    result.push({ studentId, role: m.role });
  }
  return result;
}

function productValues(fields: ProductFields) {
  const { members: _members, ...rest } = fields;
  return rest;
}

export const createProductAction = action<typeof productCreateSchema, OwnerPolicy, MutationResult>(
  {
    key: "product.create",
    module: "products",
    policy: (viewer, _input, ctx) => ownerPolicy(viewer, ctx),
    audit: audit("product.create"),
  },
  productCreateSchema,
  async ({ input, policy, tx }) => {
    const sourceWorkItemId = input.sourceWorkItemId ?? null;
    if (sourceWorkItemId) {
      const [project] = await tx
        .select({ id: schema.workItem.id })
        .from(schema.workItem)
        .where(
          and(
            eq(schema.workItem.id, sourceWorkItemId),
            eq(schema.workItem.studentId, policy.studentId),
            eq(schema.workItem.kind, "project"),
            isNull(schema.workItem.deletedAt),
            isNull(schema.workItem.archivedAt),
          ),
        )
        .limit(1);
      if (!project) throw new NotFoundError("Project not found.");
      const [linked] = await tx
        .select({ id: schema.product.id })
        .from(schema.product)
        .where(
          and(eq(schema.product.sourceWorkItemId, project.id), isNull(schema.product.deletedAt)),
        )
        .limit(1);
      if (linked)
        throw new ValidationError("This project is already published as a product.", [
          { path: "sourceWorkItemId", message: "This project is already published as a product." },
        ]);
    }
    const members = await resolveMembers(input.fields.members, policy.studentId, tx);
    const [row] = await tx
      .insert(schema.product)
      .values({
        ...productValues(input.fields),
        slug: await freeSlug(input.fields.name, tx),
        ownerStudentId: policy.studentId,
        sourceWorkItemId,
      })
      .returning();
    if (!row) throw new Error("Product insert returned no row.");
    if (members.length > 0)
      await tx
        .insert(schema.productMember)
        .values(members.map((m) => ({ ...m, productId: row.id })));
    await enqueueStudentRecompute(policy.studentId, tx);
    return {
      id: row.id,
      slug: row.slug,
      campusId: policy.campusId,
      before: null,
      after: { ...row, members },
    };
  },
);

export const updateProductAction = action<typeof productUpdateSchema, EditorPolicy, MutationResult>(
  {
    key: "product.update",
    module: "products",
    policy: (viewer, input, ctx) => editorPolicy(viewer, ctx, input.id),
    audit: audit("product.update"),
  },
  productUpdateSchema,
  async ({ input, policy, tx }) => {
    const { row: before } = await lockProduct(policy, tx);
    const members = await resolveMembers(input.fields.members, before.ownerStudentId, tx);
    const [row] = await tx
      .update(schema.product)
      .set(productValues(input.fields))
      .where(eq(schema.product.id, before.id))
      .returning();
    if (!row) throw new Error("Product update returned no row.");
    await tx.delete(schema.productMember).where(eq(schema.productMember.productId, row.id));
    if (members.length > 0)
      await tx
        .insert(schema.productMember)
        .values(members.map((m) => ({ ...m, productId: row.id })));
    await enqueueStudentRecompute(row.ownerStudentId, tx);
    return {
      id: row.id,
      slug: row.slug,
      campusId: policy.campusId,
      before,
      after: { ...row, members },
    };
  },
);

/**
 * Hide or show a product. A product hidden by the campus president can only be shown again by a
 * campus president, so moderation sticks.
 */
export const setProductVisibilityAction = action<
  typeof productVisibilitySchema,
  EditorPolicy,
  MutationResult
>(
  {
    key: "product.visibility",
    module: "products",
    policy: (viewer, input, ctx) => editorPolicy(viewer, ctx, input.id),
    audit: audit("product.visibility"),
  },
  productVisibilitySchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new UnauthenticatedError();
    const { row: before, ownerUserId } = await lockProduct(policy, tx);
    if (
      !input.hidden &&
      policy.role === "owner" &&
      before.hiddenBy !== null &&
      before.hiddenBy !== ownerUserId
    )
      throw new ForbiddenError(
        "Your campus president hid this product. Ask them to show it again.",
        "role_forbidden",
      );
    const [row] = await tx
      .update(schema.product)
      .set(
        input.hidden
          ? { status: "hidden", hiddenAt: new Date(), hiddenBy: viewer.userId }
          : { status: "published", hiddenAt: null, hiddenBy: null },
      )
      .where(eq(schema.product.id, before.id))
      .returning();
    if (!row) throw new Error("Product update returned no row.");
    return { id: row.id, slug: row.slug, campusId: policy.campusId, before, after: row };
  },
);

/** Soft delete: the row and its images stay for the audit trail. */
export const deleteProductAction = action<typeof productTargetSchema, EditorPolicy, MutationResult>(
  {
    key: "product.delete",
    module: "products",
    policy: (viewer, input, ctx) => editorPolicy(viewer, ctx, input.id),
    audit: audit("product.delete"),
  },
  productTargetSchema,
  async ({ policy, tx }) => {
    const { row: before } = await lockProduct(policy, tx);
    const [row] = await tx
      .update(schema.product)
      .set({ deletedAt: new Date() })
      .where(eq(schema.product.id, before.id))
      .returning();
    if (!row) throw new Error("Product delete returned no row.");
    await enqueueStudentRecompute(row.ownerStudentId, tx);
    return { id: row.id, slug: row.slug, campusId: policy.campusId, before, after: row };
  },
);

/** Undo a delete. Refused if the same project was published again as another product. */
export const restoreProductAction = action<
  typeof productTargetSchema,
  EditorPolicy,
  MutationResult
>(
  {
    key: "product.restore",
    module: "products",
    policy: (viewer, input, ctx) => editorPolicy(viewer, ctx, input.id, "deleted"),
    audit: audit("product.restore"),
  },
  productTargetSchema,
  async ({ policy, tx }) => {
    const { row: before } = await lockProduct(policy, tx, "deleted");
    if (before.sourceWorkItemId) {
      const [other] = await tx
        .select({ id: schema.product.id })
        .from(schema.product)
        .where(
          and(
            eq(schema.product.sourceWorkItemId, before.sourceWorkItemId),
            isNull(schema.product.deletedAt),
          ),
        )
        .limit(1);
      if (other) {
        const message = "This project is already published as another product.";
        throw new ValidationError(message, [{ path: "id", message }]);
      }
    }
    const [row] = await tx
      .update(schema.product)
      .set({ deletedAt: null })
      .where(eq(schema.product.id, before.id))
      .returning();
    if (!row) throw new Error("Product restore returned no row.");
    await enqueueStudentRecompute(row.ownerStudentId, tx);
    return { id: row.id, slug: row.slug, campusId: policy.campusId, before, after: row };
  },
);

const IMAGE_EXTENSIONS: Readonly<Record<ProductImageType, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

/** Check the file really is the image type it claims (never trust the browser's type). */
function matchesImageType(bytes: Uint8Array, type: ProductImageType): boolean {
  const at = (i: number) => bytes[i] ?? -1;
  const ascii = (from: number, text: string) =>
    [...text].every((ch, i) => at(from + i) === ch.charCodeAt(0));
  if (type === "image/png") return at(0) === 0x89 && ascii(1, "PNG");
  if (type === "image/jpeg") return at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff;
  return ascii(0, "RIFF") && ascii(8, "WEBP");
}

/** Upload a logo (replaces the old one) or add a screenshot (up to five). */
export const uploadProductImageAction = action<
  typeof productImageSchema,
  EditorPolicy,
  ProductImageResult
>(
  {
    key: "product.image_upload",
    module: "products",
    policy: (viewer, input, ctx) => editorPolicy(viewer, ctx, input.id),
    audit: audit("product.image_upload"),
  },
  productImageSchema,
  async ({ input, policy, tx }) => {
    const { row: before } = await lockProduct(policy, tx);
    const limit = input.kind === "logo" ? PRODUCT_LIMITS.logoBytes : PRODUCT_LIMITS.screenshotBytes;
    const issue = (message: string) => new ValidationError(message, [{ path: "file", message }]);
    if (input.bytes.byteLength === 0) throw issue("Choose an image.");
    if (input.bytes.byteLength > limit)
      throw issue(`The image must be ${limit / (1024 * 1024)} MB or smaller.`);
    if (!matchesImageType(input.bytes, input.contentType))
      throw issue("Use a PNG, JPG or WebP image.");

    let position = 0;
    if (input.kind === "screenshot") {
      const taken = await tx
        .select({ position: schema.productScreenshot.position })
        .from(schema.productScreenshot)
        .where(eq(schema.productScreenshot.productId, before.id));
      const used = new Set(taken.map((s) => s.position));
      position = [0, 1, 2, 3, 4].find((p) => !used.has(p)) ?? -1;
      if (position < 0) throw issue(`Add at most ${PRODUCT_LIMITS.screenshots} screenshots.`);
    }

    const path = `products/${before.id}/${newId()}.${IMAGE_EXTENSIONS[input.contentType]}`;
    await uploadFile(PRODUCT_MEDIA_BUCKET, path, input.bytes, input.contentType);

    if (input.kind === "logo") {
      await tx
        .update(schema.product)
        .set({ logoPath: path })
        .where(eq(schema.product.id, before.id));
      return {
        id: before.id,
        slug: before.slug,
        campusId: policy.campusId,
        before: { logoPath: before.logoPath },
        after: { logoPath: path },
        removedPaths: before.logoPath ? [before.logoPath] : [],
      };
    }
    await tx.insert(schema.productScreenshot).values({ productId: before.id, path, position });
    return {
      id: before.id,
      slug: before.slug,
      campusId: policy.campusId,
      before: null,
      after: { screenshot: path, position },
      removedPaths: [],
    };
  },
);

/** Remove the logo (no screenshot id) or one screenshot. */
export const removeProductImageAction = action<
  typeof productImageRemoveSchema,
  EditorPolicy,
  ProductImageResult
>(
  {
    key: "product.image_remove",
    module: "products",
    policy: (viewer, input, ctx) => editorPolicy(viewer, ctx, input.id),
    audit: audit("product.image_remove"),
  },
  productImageRemoveSchema,
  async ({ input, policy, tx }) => {
    const { row: before } = await lockProduct(policy, tx);
    if (!input.screenshotId) {
      await tx
        .update(schema.product)
        .set({ logoPath: null })
        .where(eq(schema.product.id, before.id));
      return {
        id: before.id,
        slug: before.slug,
        campusId: policy.campusId,
        before: { logoPath: before.logoPath },
        after: { logoPath: null },
        removedPaths: before.logoPath ? [before.logoPath] : [],
      };
    }
    const [shot] = await tx
      .delete(schema.productScreenshot)
      .where(
        and(
          eq(schema.productScreenshot.id, input.screenshotId),
          eq(schema.productScreenshot.productId, before.id),
        ),
      )
      .returning();
    if (!shot) throw new NotFoundError("Screenshot not found.");
    return {
      id: before.id,
      slug: before.slug,
      campusId: policy.campusId,
      before: { screenshot: shot.path, position: shot.position },
      after: null,
      removedPaths: [shot.path],
    };
  },
);

/** Best-effort delete of replaced images after the change committed; a leftover file is harmless. */
export async function removeProductFiles(paths: readonly string[]): Promise<void> {
  try {
    await removeFiles(PRODUCT_MEDIA_BUCKET, paths);
  } catch {
    // Storage not configured or temporarily down: the object stays orphaned, nothing breaks.
  }
}

/**
 * Short-lived signed URLs for product images, keyed by path. Paths the storage cannot sign (or a
 * missing Supabase config in development) are left out, so pages render without images.
 */
export async function productImageUrls(
  paths: readonly (string | null)[],
): Promise<ReadonlyMap<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const entries = await Promise.all(
    unique.map(async (path) => {
      try {
        return [path, await signedFileUrl(PRODUCT_MEDIA_BUCKET, path, 600)] as const;
      } catch {
        return null;
      }
    }),
  );
  return new Map(entries.filter((e) => e !== null));
}

/** Active campuses, for the campus filter. */
export async function listProductCampuses(
  scope: Scope,
  db: Executor = getDb(),
): Promise<readonly { readonly id: string; readonly name: string }[]> {
  assertReadScope(scope);
  return db
    .select({ id: schema.campus.id, name: schema.campus.name })
    .from(schema.campus)
    .where(eq(schema.campus.status, "active"))
    .orderBy(asc(schema.campus.name));
}
