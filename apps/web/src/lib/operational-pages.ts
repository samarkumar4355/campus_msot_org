import { z } from "zod";

import {
  ForbiddenError,
  recordAuthzDenied,
  scopeFor,
  ValidationError,
  type Module,
  type Scope,
  type Viewer,
} from "@campus-msot/core/authz";
import { listAuditFeed, type AuditFeedPage, type DalExecutor } from "@campus-msot/core/dal";
import { type AuditQuery } from "@campus-msot/core/list";

export interface AuditPageResult {
  readonly data: AuditFeedPage;
  readonly error?: string;
}
export async function loadAuditPage(scope: Scope, query: AuditQuery): Promise<AuditPageResult> {
  try {
    return { data: await listAuditFeed(scope, query) };
  } catch (error) {
    if (error instanceof ValidationError)
      return { data: { total: 0, rows: [] }, error: error.message };
    throw error;
  }
}

export async function operationalScope(
  viewer: Viewer,
  module: Module,
  route: string,
  requested?: string,
  db?: DalExecutor,
): Promise<Scope> {
  if (requested && !z.uuid().safeParse(requested).success)
    throw new ValidationError("Invalid campus filter.");
  try {
    return await scopeFor(viewer, module, "read", {
      ...(db ? { db } : {}),
      ...(requested ? { requestedCampusId: requested } : {}),
    });
  } catch (error) {
    const grant = viewer.grants.find((value) => value.role === "campus_admin");
    if (
      error instanceof ForbiddenError &&
      requested &&
      grant?.role === "campus_admin" &&
      grant.campusId !== requested
    ) {
      await recordAuthzDenied(
        {
          viewer,
          actionKey: route,
          module,
          assignedCampusId: grant.campusId,
          requestedCampusId: requested,
          detail: "Campus filter differs from the active grant.",
        },
        db ? { db } : {},
      );
    }
    throw error;
  }
}
