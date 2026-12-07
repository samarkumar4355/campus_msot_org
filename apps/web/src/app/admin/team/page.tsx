import { ForbiddenError } from "@campus-msot/core/authz";
import { listCampusTeam } from "@campus-msot/core/dal";

import { TeamView } from "@/components/admin/operational-views";
import { PermissionDenied } from "@/components/ui/feedback";
import { operationalScope } from "@/lib/operational-pages";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Team · Campus Admin" };
interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}
export default async function TeamPage({ searchParams }: Props) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const params = await searchParams;
  const requested = typeof params.campusId === "string" ? params.campusId : undefined;
  const scope = await operationalScope(
    access.data.viewer,
    "admin_team",
    "route.admin.team",
    requested,
  ).catch((error: unknown) => {
    if (error instanceof ForbiddenError) return null;
    throw error;
  });
  if (!scope) return <PermissionDenied whoCanSee="Campus Admins assigned to this campus." />;
  return <TeamView rows={await listCampusTeam(scope, requested)} />;
}
