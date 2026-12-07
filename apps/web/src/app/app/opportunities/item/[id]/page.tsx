import { notFound } from "next/navigation";
import { z } from "zod";

import type { Metadata } from "next";

import { OpportunityDetail } from "@/components/opportunities/student-portal";
import { loadOpportunityItem } from "@/lib/student-opportunities";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = { title: "Opportunity", robots: { index: false, follow: false } };
export default async function Page({ params }: { readonly params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const access = await checkMemberZoneAccess(`/app/opportunities/item/${id}`);
  if (!access.allowed) return null;
  const item = await loadOpportunityItem(access.data.viewer, id);
  return (
    <OpportunityDetail
      item={item.opportunity}
      campusName={item.campusName}
      bookmarked={item.bookmarked}
    />
  );
}
