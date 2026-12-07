import { and, asc, desc, eq, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";
import { EVENT_CATEGORIES, EVENT_VISIBILITIES } from "@campus-msot/db";

import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "../authz";
import { auditedRead } from "../authz/read-audit";
import { assertValidScope } from "../dal";
import { defineList, type ListQuery } from "../list";
import { eventCreateSchema, eventDeleteSchema, eventUpdateSchema, type EventFields } from "./input";

export * from "./input";
export * from "./public";
export * from "./member";

type EventRow = typeof schema.event.$inferSelect;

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
  if (scope.audience !== "campus_admin_staff" && scope.audience !== "campus_admin_student") {
    throw new ForbiddenError("Staff access required.", "role_forbidden");
  }
  if (scope.campusIds === "all" || scope.campusIds.length !== 1) {
    throw new Error("Invalid campus scope.");
  }
  return scope.campusIds[0];
}

async function managePolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  requestedCampusId?: string | null,
): Promise<ManagePolicy> {
  const scope = await ctx.scopeFor(
    "events_clubs",
    "write",
    typeof requestedCampusId === "string" ? { requestedCampusId } : undefined,
  );
  const campusId = staffCampusId(scope);
  const decision = can(viewer, "events_clubs:manage", campusId ? { campusId } : {});
  if (!decision.allowed) {
    throw new ForbiddenError(decision.message, decision.reason);
  }
  if (campusId !== null) {
    if (requestedCampusId === null) {
      throw new ForbiddenError(
        "Campus admins may create or manage only their own campus's events.",
        "super_admin_only",
      );
    }
    if (requestedCampusId !== undefined && requestedCampusId !== campusId) {
      throw new ForbiddenError(
        "Requested campus does not match assigned campus grant.",
        "campus_scope_mismatch",
      );
    }
  }
  return { scope, campusId };
}

async function ensureCampusExists(campusId: string, db: Executor): Promise<void> {
  const [row] = await db
    .select({ id: schema.campus.id })
    .from(schema.campus)
    .where(eq(schema.campus.id, campusId))
    .limit(1);
  if (!row) {
    throw new NotFoundError("Campus not found.");
  }
}

async function ensureSlugAvailable(
  slug: string,
  excludeId: string | null,
  db: Executor,
): Promise<void> {
  const [existing] = await db
    .select({ id: schema.event.id })
    .from(schema.event)
    .where(eq(schema.event.slug, slug))
    .limit(1);
  if (existing && existing.id !== excludeId) {
    throw new ValidationError("An event with this slug already exists.");
  }
}

function eventColumns(fields: EventFields) {
  return {
    slug: fields.slug,
    title: fields.title,
    descriptionMd: fields.descriptionMd,
    posterUrl: fields.posterUrl,
    registrationUrl: fields.registrationUrl,
    startsAt: fields.startsAt,
    endsAt: fields.endsAt,
    category: fields.category,
    visibility: fields.visibility,
    speakerName: fields.speakerName,
    speakerConsent: fields.speakerConsent,
  };
}

async function loadManagedEvent(
  id: string,
  policy: ManagePolicy,
  db: Executor,
  lock = false,
): Promise<EventRow> {
  const where = policy.campusId
    ? and(eq(schema.event.id, id), eq(schema.event.campusId, policy.campusId))
    : eq(schema.event.id, id);
  const query = db.select().from(schema.event).where(where).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  if (!row) {
    throw new NotFoundError("Event not found.");
  }
  return row;
}

const audit = (name: string) => ({
  action: name,
  entityType: "event",
  entityId: ({ result }: { result: MutationResult }) => result.id,
  campusId: ({ result }: { result: MutationResult }) => result.campusId,
  before: ({ result }: { result: MutationResult }) => result.before,
  after: ({ result }: { result: MutationResult }) => result.after,
});

export const createEventAction = action<typeof eventCreateSchema, ManagePolicy, MutationResult>(
  {
    key: "event.create",
    module: "events_clubs",
    policy: (viewer, input, ctx) => managePolicy(viewer, ctx, input.campusId),
    audit: audit("event.create"),
  },
  eventCreateSchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new ForbiddenError();
    const targetCampusId = policy.campusId ?? input.campusId ?? null;
    if (policy.campusId === null && targetCampusId !== null) {
      await ensureCampusExists(targetCampusId, tx);
    }
    await ensureSlugAvailable(input.fields.slug, null, tx);

    const [row] = await tx
      .insert(schema.event)
      .values({
        ...eventColumns(input.fields),
        campusId: targetCampusId,
        createdBy: viewer.userId,
        updatedBy: viewer.userId,
      })
      .returning();
    if (!row) throw new Error("Event insert returned no row.");
    return { id: row.id, campusId: row.campusId, before: null, after: row };
  },
);

export const updateEventAction = action<typeof eventUpdateSchema, ManagePolicy, MutationResult>(
  {
    key: "event.update",
    module: "events_clubs",
    policy: (viewer, input, ctx) => managePolicy(viewer, ctx, input.campusId),
    audit: audit("event.update"),
  },
  eventUpdateSchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new ForbiddenError();
    const before = await loadManagedEvent(input.id, policy, tx, true);
    const nextCampusId =
      policy.campusId !== null
        ? policy.campusId
        : input.campusId !== undefined
          ? input.campusId
          : before.campusId;
    if (policy.campusId === null && nextCampusId !== null && nextCampusId !== before.campusId) {
      await ensureCampusExists(nextCampusId, tx);
    }
    await ensureSlugAvailable(input.fields.slug, input.id, tx);

    const [after] = await tx
      .update(schema.event)
      .set({
        ...eventColumns(input.fields),
        campusId: nextCampusId,
        updatedBy: viewer.userId,
      })
      .where(eq(schema.event.id, input.id))
      .returning();
    if (!after) throw new Error("Event update returned no row.");
    return { id: input.id, campusId: after.campusId, before, after };
  },
);

export const deleteEventAction = action<typeof eventDeleteSchema, ManagePolicy, MutationResult>(
  {
    key: "event.delete",
    module: "events_clubs",
    policy: (viewer, _input, ctx) => managePolicy(viewer, ctx),
    audit: audit("event.delete"),
  },
  eventDeleteSchema,
  async ({ input, policy, tx }) => {
    const before = await loadManagedEvent(input.id, policy, tx, true);
    await tx.delete(schema.event).where(eq(schema.event.id, input.id));
    return { id: input.id, campusId: before.campusId, before, after: null };
  },
);

export const EVENT_LIST_FILTERS = {
  category: z.enum(EVENT_CATEGORIES),
  visibility: z.enum(EVENT_VISIBILITIES),
  scope: z.enum(["global", "campus"]),
  campusId: z.uuid(),
  keyword: z.string().trim().min(1).max(160),
  upcoming: z.stringbool(),
};

export const EVENT_LIST = defineList({
  sortKeys: ["starts", "created", "title"] as const,
  defaultSort: { key: "starts", dir: "asc" },
  filters: EVENT_LIST_FILTERS,
});

export type EventListQuery = ListQuery<"starts" | "created" | "title", typeof EVENT_LIST_FILTERS>;

export async function listAdminEventRows(
  scope: Scope,
  query: EventListQuery,
  db: Executor = getDb(),
) {
  const campusId = staffCampusId(scope);
  if (campusId && query.filters.campusId && query.filters.campusId !== campusId) {
    throw new ForbiddenError(
      "Requested campus is outside the assigned grant.",
      "campus_scope_mismatch",
    );
  }
  const t = schema.event;
  const where = and(
    query.filters.upcoming ? sql`${t.startsAt} >= now()` : undefined,
    campusId ? eq(t.campusId, campusId) : undefined,
    !campusId && query.filters.campusId ? eq(t.campusId, query.filters.campusId) : undefined,
    !campusId && query.filters.scope === "global" ? isNull(t.campusId) : undefined,
    !campusId && query.filters.scope === "campus" ? isNotNull(t.campusId) : undefined,
    query.filters.category ? eq(t.category, query.filters.category) : undefined,
    query.filters.visibility ? eq(t.visibility, query.filters.visibility) : undefined,
    query.filters.keyword
      ? or(
          ilike(t.title, `%${query.filters.keyword}%`),
          ilike(t.slug, `%${query.filters.keyword}%`),
          ilike(t.speakerName, `%${query.filters.keyword}%`),
        )
      : undefined,
  );
  const sortCol =
    query.sort.key === "created" ? t.createdAt : query.sort.key === "title" ? t.title : t.startsAt;
  return db
    .select({
      event: t,
      campusName: schema.campus.name,
      creator: schema.user.name,
      updater: sql<string>`updater.name`,
    })
    .from(t)
    .leftJoin(schema.campus, eq(schema.campus.id, t.campusId))
    .innerJoin(schema.user, eq(schema.user.id, t.createdBy))
    .innerJoin(sql`"user" AS updater`, sql`updater.id = ${t.updatedBy}`)
    .where(where)
    .orderBy(query.sort.dir === "desc" ? desc(sortCol) : asc(sortCol), asc(t.id));
}

export async function listAdminEvents(scope: Scope, db: Executor = getDb()) {
  return listAdminEventRows(scope, EVENT_LIST.defaults(), db);
}

export async function getAdminEvent(scope: Scope, id: string, db: Executor = getDb()) {
  return auditedRead(scope, id, db, async () => {
    const campusId = staffCampusId(scope);
    const where = campusId
      ? and(eq(schema.event.id, id), eq(schema.event.campusId, campusId))
      : eq(schema.event.id, id);
    const [row] = await db.select().from(schema.event).where(where).limit(1);
    if (!row) {
      throw new NotFoundError("Event not found.");
    }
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
      creatorName: creator?.name ?? "Unknown",
      updaterName: updater?.name ?? "Unknown",
    };
  });
}

export async function listEventCampuses(scope: Scope, db: Executor = getDb()) {
  staffCampusId(scope);
  return db
    .select({ id: schema.campus.id, name: schema.campus.name })
    .from(schema.campus)
    .where(campusCondition(schema.campus.id, scope.campusIds))
    .orderBy(asc(schema.campus.name));
}
