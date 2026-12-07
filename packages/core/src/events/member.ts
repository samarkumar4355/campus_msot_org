import { and, asc, eq, isNull, or, sql } from "drizzle-orm";

import {
  getDb,
  schema,
  type EVENT_CATEGORIES,
  type EVENT_VISIBILITIES,
  type Executor,
} from "@campus-msot/db";

import { can, ForbiddenError, type Scope, type Viewer } from "../authz";
import { assertValidScope } from "../dal";

export interface MemberEvent {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly descriptionMd: string;
  readonly posterUrl: string | null;
  readonly registrationUrl: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly category: (typeof EVENT_CATEGORIES)[number];
  readonly visibility: (typeof EVENT_VISIBILITIES)[number];
  readonly isGlobal: boolean;
  readonly campusName: string | null;
  readonly speakerName: string | null;
}

/**
 * List events visible to an authenticated verified student: own campus plus global (`campus_id IS NULL`),
 * ordered with upcoming/ongoing events first (soonest start first) and past events afterwards (most recent first).
 */
export async function listMemberEvents(
  viewer: Viewer,
  scope: Scope,
  options: { readonly category?: (typeof EVENT_CATEGORIES)[number] } = {},
  db: Executor = getDb(),
): Promise<MemberEvent[]> {
  assertValidScope(scope);
  if (
    !viewer.authenticated ||
    !scope.ownStudentId ||
    scope.audience !== "members" ||
    scope.campusIds === "all" ||
    scope.campusIds.length !== 1
  ) {
    throw new ForbiddenError("Active student access required.", "role_forbidden");
  }
  const decision = can(viewer, "events_clubs:read", { campusId: scope.campusIds[0] });
  if (!decision.allowed) {
    throw new ForbiddenError(decision.message, decision.reason);
  }

  const campusId = scope.campusIds[0];
  const t = schema.event;
  const rows = await db
    .select({
      event: t,
      campusName: schema.campus.name,
    })
    .from(t)
    .leftJoin(schema.campus, eq(schema.campus.id, t.campusId))
    .where(
      and(
        or(eq(t.campusId, campusId), isNull(t.campusId)),
        options.category ? eq(t.category, options.category) : undefined,
      ),
    )
    .orderBy(
      sql`CASE WHEN ${t.endsAt} >= now() THEN 0 ELSE 1 END ASC`,
      sql`CASE WHEN ${t.endsAt} >= now() THEN EXTRACT(EPOCH FROM ${t.startsAt}) ELSE -EXTRACT(EPOCH FROM ${t.startsAt}) END ASC`,
      asc(t.id),
    );

  return rows.map(({ event: row, campusName }) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    descriptionMd: row.descriptionMd,
    posterUrl: row.posterUrl ?? null,
    registrationUrl: row.registrationUrl,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    category: row.category,
    visibility: row.visibility,
    isGlobal: row.campusId === null,
    campusName: row.campusId === null ? null : (campusName ?? "Campus"),
    speakerName:
      row.visibility === "public" && !row.speakerConsent ? null : (row.speakerName ?? null),
  }));
}
