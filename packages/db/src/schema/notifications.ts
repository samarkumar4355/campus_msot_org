import { index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamptz } from "./columns";

export const notification = pgTable(
  "notification",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    eventKey: text("event_key").notNull().unique(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    readAt: timestamptz("read_at"),
    emailSentAt: timestamptz("email_sent_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("notification_user_created_idx").on(t.userId, t.createdAt),
    index("notification_user_read_idx").on(t.userId, t.readAt),
  ],
);
