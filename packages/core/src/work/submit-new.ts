import { getDb, withTransaction } from "@campus-msot/db";

import { createWorkDraftAction, submitWorkAction } from "./actions";

import type { ActionRuntimeDeps } from "../authz";

/** Both audited actions commit together, so a failed submission cannot leave a duplicate draft. */
export async function submitNewWork(input: unknown, deps: ActionRuntimeDeps = {}) {
  const transact: NonNullable<ActionRuntimeDeps["withTransaction"]> =
    deps.withTransaction ?? ((fn) => withTransaction(deps.db ?? getDb(), fn));
  return transact(async (tx) => {
    const runtime: ActionRuntimeDeps = { ...deps, db: tx, withTransaction: (fn) => fn(tx) };
    const draft = await createWorkDraftAction(input, runtime);
    return submitWorkAction({ id: draft.id, version: draft.version }, runtime);
  });
}
