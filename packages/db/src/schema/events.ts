import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

import { user } from "./auth";
import { club } from "./clubs";
import { idColumn, timestamps, timestamptz } from "./columns";
import { campus } from "./tenancy";

export const EVENT_CATEGORIES = [
  "webinar",
  "workshop",
  "contest",
  "programme",
  "seminar",
  "meetup",
  "other",
] as const;

export const EVENT_VISIBILITIES = ["members", "public"] as const;

export const event = pgTable(
  "event",
  {
    id: idColumn(),
    /** NULL means global event (HQ only); non-NULL means campus-scoped event. */
    campusId: uuid("campus_id").references(() => campus.id),
    clubId: uuid("club_id").references(() => club.id, { onDelete: "set null" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    descriptionMd: text("description_md").notNull(),
    posterUrl: text("poster_url"),
    registrationUrl: text("registration_url").notNull(),
    startsAt: timestamptz("starts_at").notNull(),
    endsAt: timestamptz("ends_at").notNull(),
    category: text("category").$type<(typeof EVENT_CATEGORIES)[number]>().notNull(),
    visibility: text("visibility")
      .$type<(typeof EVENT_VISIBILITIES)[number]>()
      .notNull()
      .default("members"),
    speakerName: text("speaker_name"),
    /** OQ-28: speaker name appears publicly only when consent is true. */
    speakerConsent: boolean("speaker_consent").notNull().default(false),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => user.id),
    ...timestamps(),
  },
  (t) => [
    unique("event_slug_key").on(t.slug),
    index("event_campus_starts_idx").on(t.campusId, t.startsAt),
    index("event_visibility_starts_idx").on(t.visibility, t.startsAt),
    check(
      "event_slug_format_check",
      sql`${t.slug} ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(${t.slug}) BETWEEN 2 AND 160`,
    ),
    check("event_title_check", sql`char_length(trim(${t.title})) BETWEEN 1 AND 200`),
    check("event_description_check", sql`char_length(trim(${t.descriptionMd})) >= 1`),
    check(
      "event_category_check",
      sql`${t.category} IN ('webinar','workshop','contest','programme','seminar','meetup','other')`,
    ),
    check("event_visibility_check", sql`${t.visibility} IN ('members','public')`),
    check("event_dates_check", sql`${t.endsAt} >= ${t.startsAt}`),
    check("event_registration_https_check", sql`${t.registrationUrl} ~ '^https://[^[:space:]]+$'`),
    check(
      "event_poster_https_check",
      sql`${t.posterUrl} IS NULL OR ${t.posterUrl} ~ '^https://[^[:space:]]+$'`,
    ),
    check(
      "event_speaker_name_check",
      sql`${t.speakerName} IS NULL OR char_length(trim(${t.speakerName})) BETWEEN 1 AND 160`,
    ),
  ],
);
