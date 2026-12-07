import Link from "next/link";

import { getCampusOverview, listHqCampusOptions, listFollowup } from "@campus-msot/core/dal";
import { FOLLOWUP_LIST } from "@campus-msot/core/list";

import { CampusOverviewView } from "@/components/admin/campus-overview";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Campus overview · Mirai HQ" };

export default async function HqCampusOverviewPage() {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const selected = await readHqCampusFilter(await listHqCampusOptions(access.data.scope));
  if (!selected)
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">Campus overview</h1>
        <p>Select one campus in the campus filter to view its overview.</p>
        <Link href="/hq" className="text-accent-text underline">
          Back to HQ
        </Link>
      </div>
    );
  const data = await getCampusOverview(access.data.scope, selected.id);
  const followup = await listFollowup(access.data.scope, {
    ...FOLLOWUP_LIST.defaults(),
    pageSize: 5,
    filters: { campusId: selected.id },
  });
  return (
    <CampusOverviewView
      data={data}
      campusName={selected.label}
      zone="hq"
      followupRows={followup.rows}
    />
  );
}
