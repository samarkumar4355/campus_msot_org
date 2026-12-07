import Link from "next/link";

import type { Metadata } from "next";

import { OpportunityCard } from "@/components/opportunities/student-portal";
import { loadSavedOpportunityList } from "@/lib/student-opportunities";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Saved opportunities",
  robots: { index: false, follow: false },
};
export default async function Page() {
  const access = await checkMemberZoneAccess("/app/opportunities/saved");
  if (!access.allowed) return null;
  const rows = await loadSavedOpportunityList(access.data.viewer);
  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 px-4 py-6">
      <Link className="text-sm underline" href="/app/opportunities">
        ← Opportunities
      </Link>
      <h1 className="text-2xl font-bold">Saved opportunities</h1>
      {rows.length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map(({ opportunity, bookmarked }) => (
            <OpportunityCard
              key={opportunity.id}
              item={opportunity}
              bookmarked={bookmarked}
              now={new Date()}
            />
          ))}
        </div>
      ) : (
        <p>No saved opportunities yet.</p>
      )}
    </div>
  );
}
