import Link from "next/link";

import type { Metadata } from "next";

import { AcademicRecord } from "@/components/academics/academic-record";
import { CodeforcesCard } from "@/components/profile/codeforces-card";
import { ManualStatsCard } from "@/components/profile/manual-stats-card";
import { MemberPreviewCard } from "@/components/profile/member-preview-card";
import { ProfileEditor } from "@/components/profile/profile-editor";
import { ProfileSlugCard } from "@/components/profile/profile-slug-card";
import { Notice } from "@/components/ui/notice";
import { loadProfilePage } from "@/lib/profile-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Edit Profile",
  robots: { index: false, follow: false },
};

interface ProfilePageProps {
  readonly searchParams: Promise<{
    saved?: string;
    resume?: string;
    resync?: string;
    manualStats?: string;
    slug?: string;
  }>;
}

export default async function ProfilePage({ searchParams }: ProfilePageProps) {
  const access = await checkMemberZoneAccess("/app/me/profile");
  if (!access.allowed) return null;
  const { snapshot, preview, codeforces, manualStats, academic } = await loadProfilePage(
    access.data.viewer,
  );
  const params = await searchParams;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div>
        <p className="text-sm text-text-muted">Member Portal</p>
        <h1 className="text-2xl font-semibold">Edit Profile</h1>
        <Link className="text-accent-text underline" href="/app/me/work">
          My Work
        </Link>
      </div>
      {params.saved === "1" ? <Notice>Profile saved.</Notice> : null}
      {params.resume === "warn" ? (
        <Notice tone="warning">
          Your resume link is not from Google Drive, OneDrive or Dropbox. Check that it opens
          without signing in.
        </Notice>
      ) : null}
      {params.resync === "1" ? (
        <Notice>Codeforces sync requested. Refresh this page shortly for updated stats.</Notice>
      ) : null}
      {params.manualStats === "1" ? <Notice>Platform stats submitted for review.</Notice> : null}
      {params.slug === "1" ? <Notice>Shareable profile link regenerated.</Notice> : null}
      <CodeforcesCard data={codeforces} />
      <ManualStatsCard accounts={manualStats} />
      <ProfileSlugCard
        profileSlug={snapshot.profile.profileSlug}
        regeneratedAt={snapshot.profile.profileSlugRegeneratedAt}
      />
      <ProfileEditor snapshot={snapshot} />
      {academic && <AcademicRecord record={academic} own />}
      <section id="member-preview" aria-labelledby="preview-heading" className="scroll-mt-6">
        <h2 id="preview-heading" className="mb-2 text-xl font-semibold">
          Preview as other students see you
        </h2>
        <p className="mb-4 text-sm text-text-muted">
          This preview shows your saved profile. Save changes to refresh it.
        </p>
        <MemberPreviewCard preview={preview} />
      </section>
    </div>
  );
}
