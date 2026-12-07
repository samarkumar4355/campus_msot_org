import { customType, timestamp, uuid } from "drizzle-orm/pg-core";

import { newId } from "../id";

/** Case-insensitive text (extension `citext`, migration 0000): emails, domains, slugs, handles. */
export const citext = customType<{ data: string; driverData: string }>({
  dataType() {
    return "citext";
  },
});

/** `uuid` primary key; UUID v7 generated in the app by {@link newId} (no DB default on purpose). */
export const idColumn = () =>
  uuid("id")
    .primaryKey()
    .$defaultFn(() => newId());

/** `timestamptz` (UTC), returned as a `Date`. */
export const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/**
 * `created_at` / `updated_at` (plan.md §9.1). `updated_at` is maintained by the `set_updated_at`
 * trigger (migration 0002), so raw SQL updates keep it correct too.
 */
export const timestamps = () => ({
  createdAt: timestamptz("created_at").notNull().defaultNow(),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
});
