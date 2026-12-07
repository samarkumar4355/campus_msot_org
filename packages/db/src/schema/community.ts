import { sql } from "drizzle-orm";
import { check, date, index, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps, timestamptz } from "./columns";
import { campus } from "./tenancy";

/**
 * Blog posts written by campus presidents (the campus manager account). Published on save: there
 * is no approval step. Public at /campus-blogs; the author's campus manages them.
 */
export const campusBlogPost = pgTable(
  "campus_blog_post",
  {
    id: idColumn(),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campus.id),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => user.id),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    summary: text("summary"),
    bodyMd: text("body_md").notNull(),
    publishedAt: timestamptz("published_at").notNull().defaultNow(),
    ...timestamps(),
  },
  (t) => [
    unique("campus_blog_post_slug_key").on(t.slug),
    index("campus_blog_post_published_idx").on(t.publishedAt),
    index("campus_blog_post_campus_idx").on(t.campusId, t.publishedAt),
    check("campus_blog_post_slug_format_check", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  ],
);

/**
 * The weekly presidents' meeting: agenda and notes shared by every campus president. Any campus
 * manager adds or edits an entry; HQ reads them.
 */
export const presidentsMeeting = pgTable(
  "presidents_meeting",
  {
    id: idColumn(),
    heldOn: date("held_on").notNull(),
    title: text("title").notNull(),
    agenda: text("agenda").notNull(),
    notes: text("notes"),
    meetingUrl: text("meeting_url"),
    /** Campus of the president who created the entry. */
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campus.id),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => user.id),
    ...timestamps(),
  },
  (t) => [
    index("presidents_meeting_held_on_idx").on(t.heldOn),
    index("presidents_meeting_campus_idx").on(t.campusId, t.heldOn),
  ],
);
