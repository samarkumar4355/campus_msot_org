import { ForbiddenError } from "@campus-msot/core/authz";
import { listBatches, listFollowup } from "@campus-msot/core/dal";
import { FOLLOWUP_LIST, FOLLOWUP_REASON_CODES } from "@campus-msot/core/list";

import { FollowupView } from "@/components/admin/operational-views";
import { PermissionDenied } from "@/components/ui/feedback";
import { operationalScope } from "@/lib/operational-pages";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Follow-up · Campus Admin" };
interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}
export default async function FollowupPage({ searchParams }: Props) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const params = await searchParams;
  const requested = typeof params.campusId === "string" ? params.campusId : undefined;
  const scope = await operationalScope(
    access.data.viewer,
    "students",
    "route.admin.followup",
    requested,
  ).catch((error: unknown) => {
    if (error instanceof ForbiddenError) return null;
    throw error;
  });
  if (!scope) return <PermissionDenied whoCanSee="Campus Admins assigned to this campus." />;
  const query = FOLLOWUP_LIST.fromSearchParams(params);
  const data = await listFollowup(scope, query);
  const batches = await listBatches(scope);
  const reasonCodes = FOLLOWUP_REASON_CODES;
  return <FollowupView data={data} query={query} batches={batches} reasonCodes={reasonCodes} />;
}
