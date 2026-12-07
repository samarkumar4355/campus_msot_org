import type { Database, Executor } from "./client";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface TransactionOptions {
  isolationLevel?: "read committed" | "repeatable read" | "serializable";
  accessMode?: "read only" | "read write";
}

/**
 * Run `fn` in a transaction: commit when it resolves, roll back when it throws (the error is
 * re-thrown). Called with an open transaction, it nests as a SAVEPOINT, so helpers can always use it.
 * INTERNAL: Phase 5 wraps data access with Scope and `action()`.
 */
export function withTransaction<T>(
  db: Executor,
  fn: (tx: Transaction) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const config = Object.keys(options).length > 0 ? options : undefined;
  return db.transaction(fn, config);
}
