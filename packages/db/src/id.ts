import { v7 as uuidv7 } from "uuid";

/**
 * New primary key: a UUID v7 (RFC 9562), time-ordered so B-tree inserts stay append-mostly
 * (plan.md §9.1).
 *
 * Generated in the app because PostgreSQL 17 (local/CI) and 16 (production floor) have no native
 * `uuidv7()`; it arrives in PostgreSQL 18. Within one process, ids are strictly increasing (the
 * `uuid` library keeps a monotonic counter for ids created in the same millisecond).
 */
export function newId(): string {
  return uuidv7();
}
