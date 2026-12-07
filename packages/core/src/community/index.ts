import { and, desc, eq } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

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
import {
  blogCreateSchema,
  blogDeleteSchema,
  blogUpdateSchema,
  meetingCreateSchema,
  meetingDeleteSchema,
  meetingUpdateSchema,
} from "./input";

export * from "./input";

// Campus community content: president blogs (public) and the weekly presidents' meeting (campus
// managers and HQ). Both are written by the campus manager account, which the Tech Club president
// runs. There is no approval step, and HQ is view-only.

const MANAGER_AUDIENCES: readonly string[] = ["campus_admin_staff", "campus_admin_student"];

interface ManagerPolicy {
  readonly scope: Scope;
  readonly campusId: string;
}
interface MutationResult {
  readonly id: string;
  readonly campusId: string;
  readonly before: unknown;
  readonly after: unknown;
}

async function managerPolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  module: "blogs" | "meetings",
): Promise<ManagerPolicy> {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const scope = await ctx.scopeFor(module, "write");
  if (
    !MANAGER_AUDIENCES.includes(scope.audience) ||
    scope.campusIds === "all" ||
    scope.campusIds.length !== 1
  )
    throw new ForbiddenError("Only a campus manager can do this.", "role_forbidden");
  const campusId = scope.campusIds[0];
  const decision = can(viewer, module === "blogs" ? "blogs:manage" : "meetings:manage", {
    campusId,
  });
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  return { scope, campusId };
}

const audit = (name: string, entityType: string) => ({
  action: name,
  entityType,
  entityId: ({ result }: { result: MutationResult }) => result.id,
  campusId: ({ result }: { result: MutationResult }) => result.campusId,
  before: ({ result }: { result: MutationResult }) => result.before,
  after: ({ result }: { result: MutationResult }) => result.after,
});

// ── Blogs ──────────────────────────────────────────────────────────────────────────────────────

export interface PublicBlogSummary {
  readonly slug: string;
  readonly title: string;
  readonly summary: string | null;
  readonly campusName: string;
  readonly authorName: string;
  readonly publishedAt: Date;
}
export interface PublicBlogPost extends PublicBlogSummary {
  readonly bodyMd: string;
}

const publicBlogColumns = {
  slug: schema.campusBlogPost.slug,
  title: schema.campusBlogPost.title,
  summary: schema.campusBlogPost.summary,
  campusName: schema.campus.name,
  authorName: schema.user.name,
  publishedAt: schema.campusBlogPost.publishedAt,
};

/** Every campus's blog posts, newest first. Public: no personal data beyond the author's name. */
export async function listPublicBlogs(
  db: Executor = getDb(),
  options: { readonly campusSlug?: string } = {},
): Promise<readonly PublicBlogSummary[]> {
  return db
    .select(publicBlogColumns)
    .from(schema.campusBlogPost)
    .innerJoin(schema.campus, eq(schema.campus.id, schema.campusBlogPost.campusId))
    .innerJoin(schema.user, eq(schema.user.id, schema.campusBlogPost.authorUserId))
    .where(
      and(
        eq(schema.campus.status, "active"),
        options.campusSlug ? eq(schema.campus.slug, options.campusSlug) : undefined,
      ),
    )
    .orderBy(desc(schema.campusBlogPost.publishedAt))
    .limit(100);
}

export async function getPublicBlog(
  slug: string,
  db: Executor = getDb(),
): Promise<PublicBlogPost | null> {
  const [row] = await db
    .select({ ...publicBlogColumns, bodyMd: schema.campusBlogPost.bodyMd })
    .from(schema.campusBlogPost)
    .innerJoin(schema.campus, eq(schema.campus.id, schema.campusBlogPost.campusId))
    .innerJoin(schema.user, eq(schema.user.id, schema.campusBlogPost.authorUserId))
    .where(and(eq(schema.campusBlogPost.slug, slug), eq(schema.campus.status, "active")))
    .limit(1);
  return row ?? null;
}

function assertManagerReadScope(scope: Scope): string {
  assertValidScope(scope);
  if (
    !MANAGER_AUDIENCES.includes(scope.audience) ||
    scope.campusIds === "all" ||
    scope.campusIds.length !== 1
  )
    throw new ForbiddenError("Only a campus manager can manage blogs.", "role_forbidden");
  return scope.campusIds[0];
}

export type ManagedBlog = typeof schema.campusBlogPost.$inferSelect;

/** The campus manager's own campus posts (any author on that campus). */
export async function listCampusBlogs(
  scope: Scope,
  db: Executor = getDb(),
): Promise<readonly ManagedBlog[]> {
  const campusId = assertManagerReadScope(scope);
  return db
    .select()
    .from(schema.campusBlogPost)
    .where(eq(schema.campusBlogPost.campusId, campusId))
    .orderBy(desc(schema.campusBlogPost.publishedAt));
}

export async function getCampusBlog(
  scope: Scope,
  id: string,
  db: Executor = getDb(),
): Promise<ManagedBlog> {
  const campusId = assertManagerReadScope(scope);
  const [row] = await db
    .select()
    .from(schema.campusBlogPost)
    .where(and(eq(schema.campusBlogPost.id, id), eq(schema.campusBlogPost.campusId, campusId)))
    .limit(1);
  if (!row) throw new NotFoundError("Blog post not found.");
  return row;
}

async function ensureSlugFree(slug: string, excludeId: string | null, db: Executor) {
  const [row] = await db
    .select({ id: schema.campusBlogPost.id })
    .from(schema.campusBlogPost)
    .where(eq(schema.campusBlogPost.slug, slug))
    .limit(1);
  if (row && row.id !== excludeId)
    throw new ValidationError("Another post already uses this web address.", [
      { path: "slug", message: "Another post already uses this web address." },
    ]);
}

async function lockBlog(policy: ManagerPolicy, id: string, tx: Executor): Promise<ManagedBlog> {
  const [row] = await tx
    .select()
    .from(schema.campusBlogPost)
    .where(
      and(eq(schema.campusBlogPost.id, id), eq(schema.campusBlogPost.campusId, policy.campusId)),
    )
    .for("update");
  if (!row) throw new NotFoundError("Blog post not found.");
  return row;
}

export const createBlogAction = action<typeof blogCreateSchema, ManagerPolicy, MutationResult>(
  {
    key: "blog.create",
    module: "blogs",
    policy: (viewer, _input, ctx) => managerPolicy(viewer, ctx, "blogs"),
    audit: audit("blog.create", "campus_blog_post"),
  },
  blogCreateSchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new UnauthenticatedError();
    await ensureSlugFree(input.fields.slug, null, tx);
    const [row] = await tx
      .insert(schema.campusBlogPost)
      .values({ ...input.fields, campusId: policy.campusId, authorUserId: viewer.userId })
      .returning();
    if (!row) throw new Error("Blog insert returned no row.");
    return { id: row.id, campusId: row.campusId, before: null, after: row };
  },
);

export const updateBlogAction = action<typeof blogUpdateSchema, ManagerPolicy, MutationResult>(
  {
    key: "blog.update",
    module: "blogs",
    policy: (viewer, _input, ctx) => managerPolicy(viewer, ctx, "blogs"),
    audit: audit("blog.update", "campus_blog_post"),
  },
  blogUpdateSchema,
  async ({ input, policy, tx }) => {
    const before = await lockBlog(policy, input.id, tx);
    await ensureSlugFree(input.fields.slug, before.id, tx);
    const [row] = await tx
      .update(schema.campusBlogPost)
      .set(input.fields)
      .where(eq(schema.campusBlogPost.id, before.id))
      .returning();
    if (!row) throw new Error("Blog update returned no row.");
    return { id: row.id, campusId: row.campusId, before, after: row };
  },
);

export const deleteBlogAction = action<typeof blogDeleteSchema, ManagerPolicy, MutationResult>(
  {
    key: "blog.delete",
    module: "blogs",
    policy: (viewer, _input, ctx) => managerPolicy(viewer, ctx, "blogs"),
    audit: audit("blog.delete", "campus_blog_post"),
  },
  blogDeleteSchema,
  async ({ input, policy, tx }) => {
    const before = await lockBlog(policy, input.id, tx);
    await tx.delete(schema.campusBlogPost).where(eq(schema.campusBlogPost.id, before.id));
    return { id: before.id, campusId: before.campusId, before, after: null };
  },
);

// ── Weekly presidents' meeting ─────────────────────────────────────────────────────────────────

export interface MeetingView {
  readonly id: string;
  readonly heldOn: string;
  readonly title: string;
  readonly agenda: string;
  readonly notes: string | null;
  readonly meetingUrl: string | null;
  readonly campusId: string;
  readonly campusName: string;
  readonly createdByName: string;
  readonly updatedAt: Date;
}

/** Campus managers (all campuses) and HQ read every meeting; students never do. */
function assertMeetingReadScope(scope: Scope): void {
  assertValidScope(scope);
  if (scope.audience !== "super_admin" && !MANAGER_AUDIENCES.includes(scope.audience))
    throw new ForbiddenError("The presidents' meeting is for campus managers and HQ.");
}

const meetingColumns = {
  id: schema.presidentsMeeting.id,
  heldOn: schema.presidentsMeeting.heldOn,
  title: schema.presidentsMeeting.title,
  agenda: schema.presidentsMeeting.agenda,
  notes: schema.presidentsMeeting.notes,
  meetingUrl: schema.presidentsMeeting.meetingUrl,
  campusId: schema.presidentsMeeting.campusId,
  campusName: schema.campus.name,
  createdByName: schema.user.name,
  updatedAt: schema.presidentsMeeting.updatedAt,
};

export async function listMeetings(
  scope: Scope,
  db: Executor = getDb(),
): Promise<readonly MeetingView[]> {
  assertMeetingReadScope(scope);
  return db
    .select(meetingColumns)
    .from(schema.presidentsMeeting)
    .innerJoin(schema.campus, eq(schema.campus.id, schema.presidentsMeeting.campusId))
    .innerJoin(schema.user, eq(schema.user.id, schema.presidentsMeeting.createdBy))
    .orderBy(desc(schema.presidentsMeeting.heldOn), desc(schema.presidentsMeeting.createdAt))
    .limit(200);
}

export async function getMeeting(
  scope: Scope,
  id: string,
  db: Executor = getDb(),
): Promise<MeetingView> {
  assertMeetingReadScope(scope);
  const [row] = await db
    .select(meetingColumns)
    .from(schema.presidentsMeeting)
    .innerJoin(schema.campus, eq(schema.campus.id, schema.presidentsMeeting.campusId))
    .innerJoin(schema.user, eq(schema.user.id, schema.presidentsMeeting.createdBy))
    .where(eq(schema.presidentsMeeting.id, id))
    .limit(1);
  if (!row) throw new NotFoundError("Meeting not found.");
  return row;
}

async function lockMeeting(id: string, tx: Executor) {
  const [row] = await tx
    .select()
    .from(schema.presidentsMeeting)
    .where(eq(schema.presidentsMeeting.id, id))
    .for("update");
  if (!row) throw new NotFoundError("Meeting not found.");
  return row;
}

export const createMeetingAction = action<
  typeof meetingCreateSchema,
  ManagerPolicy,
  MutationResult
>(
  {
    key: "meeting.create",
    module: "meetings",
    policy: (viewer, _input, ctx) => managerPolicy(viewer, ctx, "meetings"),
    audit: audit("meeting.create", "presidents_meeting"),
  },
  meetingCreateSchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new UnauthenticatedError();
    const [row] = await tx
      .insert(schema.presidentsMeeting)
      .values({
        ...input.fields,
        campusId: policy.campusId,
        createdBy: viewer.userId,
        updatedBy: viewer.userId,
      })
      .returning();
    if (!row) throw new Error("Meeting insert returned no row.");
    return { id: row.id, campusId: row.campusId, before: null, after: row };
  },
);

/** Every president reads every entry; only the campus that added an entry edits it. */
export const updateMeetingAction = action<
  typeof meetingUpdateSchema,
  ManagerPolicy,
  MutationResult
>(
  {
    key: "meeting.update",
    module: "meetings",
    policy: (viewer, _input, ctx) => managerPolicy(viewer, ctx, "meetings"),
    audit: audit("meeting.update", "presidents_meeting"),
  },
  meetingUpdateSchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new UnauthenticatedError();
    const before = await lockMeeting(input.id, tx);
    if (before.campusId !== policy.campusId) throw new NotFoundError("Meeting not found.");
    const [row] = await tx
      .update(schema.presidentsMeeting)
      .set({ ...input.fields, updatedBy: viewer.userId })
      .where(eq(schema.presidentsMeeting.id, before.id))
      .returning();
    if (!row) throw new Error("Meeting update returned no row.");
    return { id: row.id, campusId: row.campusId, before, after: row };
  },
);

/** Only the campus that created an entry may delete it. */
export const deleteMeetingAction = action<
  typeof meetingDeleteSchema,
  ManagerPolicy,
  MutationResult
>(
  {
    key: "meeting.delete",
    module: "meetings",
    policy: (viewer, _input, ctx) => managerPolicy(viewer, ctx, "meetings"),
    audit: audit("meeting.delete", "presidents_meeting"),
  },
  meetingDeleteSchema,
  async ({ input, policy, tx }) => {
    const before = await lockMeeting(input.id, tx);
    if (before.campusId !== policy.campusId) throw new NotFoundError("Meeting not found.");
    await tx.delete(schema.presidentsMeeting).where(eq(schema.presidentsMeeting.id, before.id));
    return { id: before.id, campusId: before.campusId, before, after: null };
  },
);
export * from "./team";
