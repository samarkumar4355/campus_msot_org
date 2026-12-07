import { asc, eq, sql } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "../authz";
import { assertValidScope } from "../dal";
import {
  landingCardCreateSchema,
  landingCardDeleteSchema,
  landingCardUpdateSchema,
  type LandingCardFields,
} from "./input";

export * from "./input";

export interface PublicLandingCard {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly link: string;
  readonly imageUrl: string | null;
  readonly order: number;
}

interface MutationResult {
  readonly id: string;
  readonly before: unknown;
  readonly after: unknown;
}

async function hqSettingsPolicy(viewer: Viewer, ctx: PolicyEvalContext): Promise<Scope> {
  const scope = await ctx.scopeFor("settings", "write");
  const decision = can(viewer, "settings:configure");
  if (!decision.allowed) {
    throw new ForbiddenError(decision.message, decision.reason);
  }
  return scope;
}

function cardColumns(fields: LandingCardFields) {
  return {
    title: fields.title,
    description: fields.description,
    link: fields.link,
    imageUrl: fields.imageUrl,
    order: fields.order,
    active: fields.active,
  };
}

const auditSettingsUpdate = {
  action: "settings.update",
  entityType: "landing_card",
  entityId: ({ result }: { result: MutationResult }) => result.id,
  before: ({ result }: { result: MutationResult }) => result.before,
  after: ({ result }: { result: MutationResult }) => result.after,
};

export const createLandingCardAction = action<
  typeof landingCardCreateSchema,
  Scope,
  MutationResult
>(
  {
    key: "landing_card.create",
    module: "settings",
    policy: (viewer, _input, ctx) => hqSettingsPolicy(viewer, ctx),
    audit: auditSettingsUpdate,
  },
  landingCardCreateSchema,
  async ({ viewer, input, tx }) => {
    if (!viewer.authenticated) throw new ForbiddenError();
    const [row] = await tx
      .insert(schema.landingCard)
      .values({
        ...cardColumns(input.fields),
        createdBy: viewer.userId,
        updatedBy: viewer.userId,
      })
      .returning();
    if (!row) throw new Error("Landing card insert returned no row.");
    return { id: row.id, before: null, after: row };
  },
);

export const updateLandingCardAction = action<
  typeof landingCardUpdateSchema,
  Scope,
  MutationResult
>(
  {
    key: "landing_card.update",
    module: "settings",
    policy: (viewer, _input, ctx) => hqSettingsPolicy(viewer, ctx),
    audit: auditSettingsUpdate,
  },
  landingCardUpdateSchema,
  async ({ viewer, input, tx }) => {
    if (!viewer.authenticated) throw new ForbiddenError();
    const [before] = await tx
      .select()
      .from(schema.landingCard)
      .where(eq(schema.landingCard.id, input.id))
      .for("update")
      .limit(1);
    if (!before) {
      throw new NotFoundError("Landing card not found.");
    }
    const [after] = await tx
      .update(schema.landingCard)
      .set({
        ...cardColumns(input.fields),
        updatedBy: viewer.userId,
      })
      .where(eq(schema.landingCard.id, input.id))
      .returning();
    if (!after) throw new Error("Landing card update returned no row.");
    return { id: input.id, before, after };
  },
);

export const deleteLandingCardAction = action<
  typeof landingCardDeleteSchema,
  Scope,
  MutationResult
>(
  {
    key: "landing_card.delete",
    module: "settings",
    policy: (viewer, _input, ctx) => hqSettingsPolicy(viewer, ctx),
    audit: auditSettingsUpdate,
  },
  landingCardDeleteSchema,
  async ({ input, tx }) => {
    const [before] = await tx
      .select()
      .from(schema.landingCard)
      .where(eq(schema.landingCard.id, input.id))
      .for("update")
      .limit(1);
    if (!before) {
      throw new NotFoundError("Landing card not found.");
    }
    await tx.delete(schema.landingCard).where(eq(schema.landingCard.id, input.id));
    return { id: input.id, before, after: null };
  },
);

/** Active landing cards rendered on `/`, ordered by `order` then creation order. */
export async function listPublicLandingCards(
  scope: Scope,
  db: Executor = getDb(),
): Promise<PublicLandingCard[]> {
  assertValidScope(scope);
  const rows = await db
    .select({
      id: schema.landingCard.id,
      title: schema.landingCard.title,
      description: schema.landingCard.description,
      link: schema.landingCard.link,
      imageUrl: schema.landingCard.imageUrl,
      order: schema.landingCard.order,
    })
    .from(schema.landingCard)
    .where(eq(schema.landingCard.active, true))
    .orderBy(
      asc(schema.landingCard.order),
      asc(schema.landingCard.createdAt),
      asc(schema.landingCard.id),
    );
  return rows;
}

export async function listAdminLandingCards(scope: Scope, db: Executor = getDb()) {
  assertValidScope(scope);
  if (scope.audience !== "super_admin") {
    throw new ForbiddenError("Super Admin access required.", "super_admin_only");
  }
  const t = schema.landingCard;
  return db
    .select({
      card: t,
      creatorName: schema.user.name,
      updaterName: sql<string>`updater.name`,
    })
    .from(t)
    .innerJoin(schema.user, eq(schema.user.id, t.createdBy))
    .innerJoin(sql`"user" AS updater`, sql`updater.id = ${t.updatedBy}`)
    .orderBy(asc(t.order), asc(t.createdAt), asc(t.id));
}
