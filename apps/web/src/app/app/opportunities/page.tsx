import type { Metadata } from "next";

import { OpportunityList } from "@/components/opportunities/student-portal";
import { loadOpportunityList, type OpportunitySearchParams } from "@/lib/student-opportunities";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Opportunities",
  robots: { index: false, follow: false },
};
export default async function Page({
  searchParams,
}: {
  readonly searchParams: Promise<OpportunitySearchParams>;
}) {
  const access = await checkMemberZoneAccess("/app/opportunities");
  if (!access.allowed) return null;
  const { data, filters } = await loadOpportunityList(access.data.viewer, await searchParams);
  return <OpportunityList {...data} filters={filters} />;
}
