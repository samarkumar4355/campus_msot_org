import { notFound } from "next/navigation";

import type { Metadata } from "next";

import { OpportunityList } from "@/components/opportunities/student-portal";
import {
  CATEGORY_PATHS,
  loadOpportunityList,
  type OpportunityCategoryPath,
  type OpportunitySearchParams,
} from "@/lib/student-opportunities";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Opportunities",
  robots: { index: false, follow: false },
};
export default async function Page({
  params,
  searchParams,
}: {
  readonly params: Promise<{ category: string }>;
  readonly searchParams: Promise<OpportunitySearchParams>;
}) {
  const { category } = await params;
  if (!(category in CATEGORY_PATHS)) notFound();
  const access = await checkMemberZoneAccess(`/app/opportunities/${category}`);
  if (!access.allowed) return null;
  const { data, filters } = await loadOpportunityList(
    access.data.viewer,
    await searchParams,
    category as OpportunityCategoryPath,
  );
  return <OpportunityList {...data} filters={filters} categoryPath={category} />;
}
