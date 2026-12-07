import { and, asc, eq } from "drizzle-orm";

import { getDb, schema, type EVENT_CATEGORIES, type Executor } from "@campus-msot/db";

import { assertValidScope } from "../dal";

import type { Scope } from "../authz";

export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export interface PublicEvent {
  readonly slug: string;
  readonly title: string;
  readonly descriptionMd: string;
  readonly posterUrl: string | null;
  readonly registrationUrl: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly category: EventCategory;
  readonly speakerName: string | null;
}

type EventRow = typeof schema.event.$inferSelect;

/**
 * Public event projector (Prompt 19.2, CR-16, OQ-28).
 * Never exposes `campusId`, `clubId`, `speakerConsent`, `createdBy`, `updatedBy`, or any
 * `visibility !== 'public'` record, and reveals `speakerName` ONLY when `speakerConsent === true`.
 */
export function projectPublicEvent(row: EventRow): PublicEvent | null {
  if (row.visibility !== "public") {
    return null;
  }
  const speakerName =
    row.speakerConsent && row.speakerName && row.speakerName.trim().length > 0
      ? row.speakerName.trim()
      : null;
  return {
    slug: row.slug,
    title: row.title,
    descriptionMd: row.descriptionMd,
    posterUrl: row.posterUrl ?? null,
    registrationUrl: row.registrationUrl,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    category: row.category,
    speakerName,
  };
}

/**
 * List strictly `visibility = 'public'` events for anonymous/public pages and `/sitemap.xml`.
 * Upcoming events are ordered soonest-first, followed by past events most-recent-first.
 */
export async function listPublicEvents(
  scope: Scope,
  options: { readonly category?: EventCategory } = {},
  db: Executor = getDb(),
): Promise<PublicEvent[]> {
  assertValidScope(scope);
  const where = and(
    eq(schema.event.visibility, "public"),
    options.category ? eq(schema.event.category, options.category) : undefined,
  );
  const rows = await db
    .select()
    .from(schema.event)
    .where(where)
    .orderBy(asc(schema.event.startsAt), asc(schema.event.id));

  const projected: PublicEvent[] = [];
  for (const row of rows) {
    const item = projectPublicEvent(row);
    if (item) projected.push(item);
  }
  return projected;
}

/**
 * Load a single public event by slug (`visibility = 'public'` only).
 * Members-only events always return `null`.
 */
export async function getPublicEventBySlug(
  scope: Scope,
  slug: string,
  db: Executor = getDb(),
): Promise<PublicEvent | null> {
  assertValidScope(scope);
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;

  const [row] = await db
    .select()
    .from(schema.event)
    .where(and(eq(schema.event.slug, normalized), eq(schema.event.visibility, "public")))
    .limit(1);

  if (!row) return null;
  return projectPublicEvent(row);
}
