import { ForbiddenError } from "@campus-msot/core/authz";
import { getCampusOverview, listFollowup } from "@campus-msot/core/dal";
import { FOLLOWUP_LIST } from "@campus-msot/core/list";

import { CampusOverviewView } from "@/components/admin/campus-overview";
import { PermissionDenied } from "@/components/ui/feedback";
import { operationalScope } from "@/lib/operational-pages";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = {
  title: "Campus Admin",
};

interface AdminHomePageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminHomePage({ searchParams }: AdminHomePageProps) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const params = await searchParams;
  const requestedCampusId = typeof params.campusId === "string" ? params.campusId : undefined;
  const scope = await operationalScope(
    access.data.viewer,
    "students",
    "route.zone.admin",
    requestedCampusId,
  ).catch((error: unknown) => {
    if (error instanceof ForbiddenError) return null;
    throw error;
  });
  if (!scope) return <PermissionDenied whoCanSee="Campus Admins assigned to this campus." />;
  const data = await getCampusOverview(scope);
  const followup = await listFollowup(scope, {
    ...FOLLOWUP_LIST.defaults(),
    pageSize: 5,
  });
  return (
    <CampusOverviewView
      data={data}
      campusName={access.data.campusName}
      zone="admin"
      followupRows={followup.rows}
    />
  );
}
