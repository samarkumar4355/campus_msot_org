import { sql } from "drizzle-orm";
import { check, index, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps } from "./columns";

export const blogPost = pgTable(
  "blog_post",
  {
    id: idColumn(),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    excerpt: text("excerpt").notNull(),
    content: text("content").notNull(),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    coverImage: text("cover_image"),
    authorId: uuid("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps(),
  },
  (t) => [
    unique("blog_post_slug_key").on(t.slug),
    index("blog_post_created_at_idx").on(t.createdAt),
    index("blog_post_author_id_created_at_idx").on(t.authorId, t.createdAt),
    check(
      "blog_post_slug_format_check",
      sql`${t.slug} ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(${t.slug}) BETWEEN 2 AND 180`,
    ),
    check("blog_post_title_check", sql`char_length(trim(${t.title})) BETWEEN 1 AND 200`),
    check("blog_post_excerpt_check", sql`char_length(trim(${t.excerpt})) BETWEEN 1 AND 500`),
    check("blog_post_content_check", sql`char_length(trim(${t.content})) >= 1`),
    check(
      "blog_post_cover_image_url_check",
      sql`${t.coverImage} IS NULL OR ${t.coverImage} ~ '^https?://[^[:space:]]+$'`,
    ),
  ],
);
