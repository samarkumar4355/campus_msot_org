import Link from "next/link";

import { scopeFor } from "@campus-msot/core/authz";
import { listMemberClubs } from "@campus-msot/core/clubs";

import type { Metadata } from "next";

import { ClubMembershipButton } from "@/components/clubs/club-membership-button";
import { StatusChip } from "@/components/ui/status-chip";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Clubs",
  robots: { index: false, follow: false },
};

export default async function MemberClubsPage() {
  const access = await checkMemberZoneAccess("/app/clubs");
  if (!access.allowed) return null;

  const scope = await scopeFor(access.data.viewer, "events_clubs", "read", {
    studentContext: true,
  });
  const clubs = await listMemberClubs(access.data.viewer, scope);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="space-y-1">
        <p className="text-sm text-text-muted">Member Portal</p>
        <h1 className="text-2xl font-semibold">Campus Clubs</h1>
        <p className="text-sm text-text-muted">
          Student clubs on your campus. Join a club to participate and view the campus member list.
        </p>
      </header>

      {clubs.length === 0 ? (
        <p className="rounded-card border border-border-subtle bg-card-bg p-5 text-sm text-text-muted">
          No clubs are listed for your campus yet.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {clubs.map((item) => (
            <li
              key={item.id}
              className="flex flex-col justify-between gap-4 rounded-card border border-border-subtle bg-card-bg p-5"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusChip tone="info" size="sm">
                    {item.category}
                  </StatusChip>
                  <span className="text-xs text-text-muted">
                    {item.memberCount} {item.memberCount === 1 ? "member" : "members"}
                  </span>
                </div>
                <h2 className="text-lg font-semibold">
                  <Link
                    href={`/app/clubs/${encodeURIComponent(item.slug)}`}
                    className="text-foreground underline decoration-border-strong underline-offset-4 hover:text-accent-text"
                  >
                    {item.name}
                  </Link>
                </h2>
                {item.leadName ? (
                  <p className="text-xs text-text-muted">Lead: {item.leadName}</p>
                ) : null}
                <p className="text-sm text-text-muted">{item.description}</p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3">
                <Link
                  href={`/app/clubs/${encodeURIComponent(item.slug)}`}
                  className="text-sm font-medium text-accent-text underline"
                >
                  View club &amp; members
                </Link>
                <ClubMembershipButton clubId={item.id} isMember={item.isMember} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
