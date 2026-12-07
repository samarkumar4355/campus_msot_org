import { scopeFor, type AuthenticatedViewer } from "@campus-msot/core/authz";
import {
  getOwnMemberContext,
  type DalExecutor,
  type OwnMemberContext,
} from "@campus-msot/core/dal";

/**
 * Member home (`/app`) data. The scope is a gated member module (`readiness`, the dashboard's
 * module), so for a student with an incomplete profile `scopeFor` throws `ProfileIncompleteError`
 * before any member data is read (plan.md §4.4 layer 2, AC-AUTH-05), even if the page guard were
 * bypassed.
 */
export async function loadMemberHome(
  viewer: AuthenticatedViewer,
  db?: DalExecutor,
): Promise<OwnMemberContext> {
  const scope = await scopeFor(viewer, "readiness", "read", db ? { db } : {});
  return getOwnMemberContext(scope, db);
}
