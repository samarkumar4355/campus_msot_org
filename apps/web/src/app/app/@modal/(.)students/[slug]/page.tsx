import { notFound } from "next/navigation";

import { StudentProfileModal } from "@/components/directory/student-profile-modal";
import {
  buildMemberProfileSubtitle,
  StudentProfileView,
} from "@/components/directory/student-profile-view";
import { loadStudentMemberProfile } from "@/lib/member-profile-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export default async function InterceptedStudentProfileModal({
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
  if (result.kind === "forbidden") return null;

  const title = result.profile.fullName ?? "Student profile";
  const description = buildMemberProfileSubtitle(result.profile) || undefined;

  return (
    <StudentProfileModal slug={decodedSlug} title={title} description={description}>
      <StudentProfileView profile={result.profile} asModal />
    </StudentProfileModal>
  );
}
