import { getDb, type Executor } from "@campus-msot/db";

import { recordAuthzDenied } from "./audit-denied";
import { ForbiddenError, NotFoundError } from "./errors";
import { getScopeAuditContext, type Scope } from "./scope";

export async function auditReadDenial(
  scope: Scope,
  entityId: string,
  db: Executor = getDb(),
): Promise<void> {
  const context = getScopeAuditContext(scope);
  if (!context?.viewer.authenticated) return;
  await recordAuthzDenied(
    {
      viewer: context.viewer,
      module: context.module,
      actionKey: `${context.module}.read`,
      entityId,
      assignedCampusId: scope.campusIds === "all" ? null : scope.campusIds[0],
      reason: "not_found",
    },
    { db },
  );
}

export async function auditedRead<T>(
  scope: Scope,
  entityId: string,
  db: Executor,
  read: () => Promise<T>,
): Promise<T> {
  let result: T;
  try {
    result = await read();
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof NotFoundError)
      await auditReadDenial(scope, entityId, db);
    throw error;
  }
  if (result === null) await auditReadDenial(scope, entityId, db);
  return result;
}
