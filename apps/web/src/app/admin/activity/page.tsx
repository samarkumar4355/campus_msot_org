import { ForbiddenError } from "@campus-msot/core/authz";
import { AUDIT_LIST } from "@campus-msot/core/list";

import { AuditView } from "@/components/admin/operational-views";
import { PermissionDenied } from "@/components/ui/feedback";
import { loadAuditPage, operationalScope } from "@/lib/operational-pages";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Activity · Campus Admin" };
interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}
export default async function ActivityPage({ searchParams }: Props) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const params = await searchParams;
  const requested = typeof params.campusId === "string" ? params.campusId : undefined;
  const scope = await operationalScope(
    access.data.viewer,
    "audit",
    "route.admin.activity",
    requested,
  ).catch((error: unknown) => {
    if (error instanceof ForbiddenError) return null;
    throw error;
  });
  if (!scope) return <PermissionDenied whoCanSee="Campus Admins assigned to this campus." />;
  const query = AUDIT_LIST.fromSearchParams(params);
  const result = await loadAuditPage(scope, query);
  return <AuditView data={result.data} error={result.error} query={query} />;
}
