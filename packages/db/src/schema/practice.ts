import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  type AnyPgColumn,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps, timestamptz } from "./columns";
import { practiceContentLicence, practiceContentStatus } from "./enums";

export const practiceContentVersion = pgTable(
  "practice_content_version",
  {
    id: idColumn(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    version: integer("version").notNull(),
    body: jsonb("body").$type<Record<string, unknown>>().notNull(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("practice_content_version_entity_version_key").on(t.entityType, t.entityId, t.version),
    check("practice_content_version_version_check", sql`${t.version} > 0`),
    check(
      "practice_content_version_entity_type_check",
      sql`char_length(trim(${t.entityType})) BETWEEN 1 AND 80`,
    ),
  ],
);

export const practiceCategory = pgTable(
  "practice_category",
  {
    id: idColumn(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    displayOrder: integer("display_order").notNull().default(0),
    parentId: uuid("parent_id").references((): AnyPgColumn => practiceCategory.id, {
      onDelete: "restrict",
    }),
    ...timestamps(),
  },
  (t) => [
    unique("practice_category_slug_key").on(t.slug),
    check(
      "practice_category_slug_format_check",
      sql`${t.slug} ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(${t.slug}) BETWEEN 2 AND 120`,
    ),
    check("practice_category_title_check", sql`char_length(trim(${t.title})) BETWEEN 1 AND 160`),
    check("practice_category_display_order_check", sql`${t.displayOrder} >= 0`),
    index("practice_category_parent_order_idx").on(t.parentId, t.displayOrder),
  ],
);

export const practiceTopic = pgTable(
  "practice_topic",
  {
    id: idColumn(),
    slug: text("slug").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => practiceCategory.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    bodyMd: text("body_md").notNull().default(""),
    difficulty: text("difficulty"),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    status: practiceContentStatus("status").notNull().default("draft"),
    licence: practiceContentLicence("licence"),
    sourceNote: text("source_note"),
    ownerReviewedAt: timestamptz("owner_reviewed_at"),
    ownerReviewedBy: uuid("owner_reviewed_by").references(() => user.id, {
      onDelete: "restrict",
    }),
    publishedVersionId: uuid("published_version_id").references(() => practiceContentVersion.id, {
      onDelete: "restrict",
    }),
    ...timestamps(),
  },
  (t) => [
    unique("practice_topic_slug_key").on(t.slug),
    check(
      "practice_topic_slug_format_check",
      sql`${t.slug} ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(${t.slug}) BETWEEN 2 AND 180`,
    ),
    check("practice_topic_title_check", sql`char_length(trim(${t.title})) BETWEEN 1 AND 200`),
    check("practice_topic_summary_check", sql`char_length(trim(${t.summary})) BETWEEN 1 AND 500`),
    check(
      "practice_topic_difficulty_check",
      sql`${t.difficulty} IS NULL OR ${t.difficulty} IN ('easy', 'medium', 'hard')`,
    ),
    check(
      "practice_topic_published_review_check",
      sql`${t.status} <> 'published' OR (
        ${t.publishedVersionId} IS NOT NULL AND
        char_length(trim(${t.bodyMd})) > 0 AND
        ${t.licence} IS NOT NULL AND
        ${t.sourceNote} IS NOT NULL AND char_length(trim(${t.sourceNote})) > 0 AND
        ${t.ownerReviewedAt} IS NOT NULL AND
        ${t.ownerReviewedBy} IS NOT NULL
      )`,
    ),
    check(
      "practice_topic_owner_review_pair_check",
      sql`(${t.ownerReviewedAt} IS NULL) = (${t.ownerReviewedBy} IS NULL)`,
    ),
    index("practice_topic_category_status_idx").on(t.categoryId, t.status),
  ],
);
