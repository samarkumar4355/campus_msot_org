import Link from "next/link";
import { notFound } from "next/navigation";

import type { Metadata } from "next";

import { StudentProfileView } from "@/components/directory/student-profile-view";
import { buttonClasses } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { loadStudentMemberProfile } from "@/lib/member-profile-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Student Profile",
  robots: { index: false, follow: false },
};

export default async function StudentMemberProfilePage({
  params,
}: {
  readonly params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const access = await checkMemberZoneAccess(`/app/students/${encodeURIComponent(decodedSlug)}`);
  if (!access.allowed) return null;

  const result = await loadStudentMemberProfile(access.data.viewer, decodedSlug);
  if (result.kind === "not_found") notFound();
  if (result.kind === "forbidden") {
    return (
      <PermissionDenied
        whoCanSee="Active students with completed onboarding."
        action={
          <Link href="/app/students" className={buttonClasses("secondary", "sm")}>
            Back to directory
          </Link>
        }
      />
    );
  }

  return <StudentProfileView profile={result.profile} />;
}
