import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps } from "./columns";

export const landingCard = pgTable(
  "landing_card",
  {
    id: idColumn(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    link: text("link").notNull(),
    imageUrl: text("image_url"),
    order: integer("order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => user.id),
    ...timestamps(),
  },
  (t) => [
    index("landing_card_active_order_idx").on(t.active, t.order),
    check("landing_card_title_check", sql`char_length(trim(${t.title})) BETWEEN 1 AND 120`),
    check(
      "landing_card_description_check",
      sql`char_length(trim(${t.description})) BETWEEN 1 AND 500`,
    ),
    check(
      "landing_card_link_check",
      sql`${t.link} ~ '^/([^/]|$)' OR ${t.link} ~ '^https://[^[:space:]]+$'`,
    ),
    check(
      "landing_card_image_https_check",
      sql`${t.imageUrl} IS NULL OR ${t.imageUrl} ~ '^https://[^[:space:]]+$'`,
    ),
    check("landing_card_order_check", sql`${t.order} >= 0`),
  ],
);
