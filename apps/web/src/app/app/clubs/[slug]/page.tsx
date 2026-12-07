import Link from "next/link";
import { notFound } from "next/navigation";

import { scopeFor } from "@campus-msot/core/authz";
import { getMemberClubBySlug } from "@campus-msot/core/clubs";

import type { Metadata } from "next";

import { ClubMembershipButton } from "@/components/clubs/club-membership-button";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { StatusChip } from "@/components/ui/status-chip";
import { formatAbsolute } from "@/lib/format-time";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Club Details",
  robots: { index: false, follow: false },
};

export default async function MemberClubDetailPage({
  params,
}: {
  readonly params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const access = await checkMemberZoneAccess(`/app/clubs/${encodeURIComponent(slug)}`);
  if (!access.allowed) return null;

  const scope = await scopeFor(access.data.viewer, "events_clubs", "read", {
    studentContext: true,
  });
  const detail = await getMemberClubBySlug(access.data.viewer, scope, slug);
  if (!detail) {
    notFound();
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Link href="/app/clubs" className="text-sm text-accent-text underline">
        ← Back to Campus Clubs
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip tone="info" size="sm">
              {detail.category}
            </StatusChip>
            {detail.myRole ? (
              <StatusChip tone="success" size="sm">
                {detail.myRole === "lead" ? "Club lead" : "Joined"}
              </StatusChip>
            ) : null}
          </div>
          <h1 className="text-2xl font-semibold">{detail.name}</h1>
          <p className="max-w-prose text-sm text-text-muted">{detail.description}</p>
          {detail.logoUrl ? (
            <p className="text-sm">
              Logo: <SafeExternalLink href={detail.logoUrl}>Open logo</SafeExternalLink>
            </p>
          ) : null}
        </div>
        <ClubMembershipButton clubId={detail.id} isMember={detail.isMember} />
      </header>

      <section
        aria-labelledby="club-lead-heading"
        className="space-y-2 rounded-card border border-border-subtle bg-card-bg p-5"
      >
        <h2 id="club-lead-heading" className="text-lg font-semibold">
          Leadership &amp; Mentors
        </h2>
        <p className="text-sm">
          <span className="font-medium">Club lead:</span>{" "}
          {detail.lead ? detail.lead.fullName : "No lead assigned"}
        </p>
        {detail.mentors.length > 0 ? (
          <ul className="list-disc pl-5 text-sm text-text-muted">
            {detail.mentors.map((mentor, idx) => (
              <li key={`${mentor.name}-${idx}`}>
                {mentor.name}
                {mentor.role ? ` · ${mentor.role}` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">No faculty or alumni mentors listed.</p>
        )}
      </section>

      <section
        aria-labelledby="club-members-heading"
        className="space-y-3 rounded-card border border-border-subtle bg-card-bg p-5"
      >
        <h2 id="club-members-heading" className="text-lg font-semibold">
          Members ({detail.members.length})
        </h2>
        {detail.members.length === 0 ? (
          <p className="text-sm text-text-muted">No members have joined yet.</p>
        ) : (
          <ul className="divide-y divide-border-subtle">
            {detail.members.map((member) => (
              <li
                key={member.studentId}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <span className="font-medium">{member.fullName}</span>
                <div className="flex items-center gap-2 text-xs text-text-muted">
                  <StatusChip tone={member.role === "lead" ? "info" : "neutral"} size="sm">
                    {member.role}
                  </StatusChip>
                  <span>Joined {formatAbsolute(member.joinedAt)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
