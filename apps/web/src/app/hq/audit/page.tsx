import { listAuditCampusOptions } from "@campus-msot/core/dal";
import { AUDIT_LIST } from "@campus-msot/core/list";

import { AuditView } from "@/components/admin/operational-views";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { loadAuditPage, operationalScope } from "@/lib/operational-pages";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Audit log · Mirai HQ" };
interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}
export default async function HqAuditPage({ searchParams }: Props) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const params = await searchParams;
  const campuses = await listAuditCampusOptions(access.data.scope);
  const selected = await readHqCampusFilter(campuses);
  const query = AUDIT_LIST.fromSearchParams(params);
  if (params.campusId === undefined && selected) query.filters.campusId = selected.id;
  const scope = await operationalScope(
    access.data.viewer,
    "audit",
    "route.hq.audit",
    query.filters.campusId,
  );
  const result = await loadAuditPage(scope, query);
  return <AuditView data={result.data} error={result.error} query={query} hq campuses={campuses} />;
}
