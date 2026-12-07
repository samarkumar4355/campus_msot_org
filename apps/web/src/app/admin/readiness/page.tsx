import { scopeFor } from "@campus-msot/core/authz";
import { listReadinessRows, READINESS_LIST } from "@campus-msot/core/scoring";

import { StaffReadinessOverview } from "@/components/readiness/staff-readiness-overview";
import { PermissionDenied } from "@/components/ui/feedback";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

interface PageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminReadinessPage({ searchParams }: PageProps) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const scope = await scopeFor(access.data.viewer, "readiness", "read");
  const query = READINESS_LIST.fromSearchParams(await searchParams);
  const rows = await listReadinessRows(scope, READINESS_LIST.defaults());
  const filtered = await listReadinessRows(scope, query);
  return <StaffReadinessOverview rows={rows} filtered={filtered} query={query} zone="admin" />;
}
