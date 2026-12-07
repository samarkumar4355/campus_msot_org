import { can, scopeFor, type Viewer } from "@campus-msot/core/authz";
import { getJobsDashboard, type JobsDashboard } from "@campus-msot/core/jobs";

import type { DalExecutor } from "@campus-msot/core/dal";

export type JobsPageData =
  { readonly status: "denied" } | { readonly status: "ok"; readonly dashboard: JobsDashboard };

export async function loadJobsPage(viewer: Viewer, db?: DalExecutor): Promise<JobsPageData> {
  if (!can(viewer, "integrations:configure").allowed) return { status: "denied" };
  const scope = await scopeFor(viewer, "integrations", "read", db ? { db } : {});
  return { status: "ok", dashboard: await getJobsDashboard(scope, db) };
}
