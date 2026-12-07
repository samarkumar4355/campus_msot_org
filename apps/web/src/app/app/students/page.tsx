import Link from "next/link";

import type { Metadata } from "next";

import { DirectoryView } from "@/components/directory/directory-view";
import { buttonClasses } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { loadDirectoryPage, type DirectorySearchParams } from "@/lib/directory-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Student Directory",
  robots: { index: false, follow: false },
};

export default async function StudentDirectoryPage({
  searchParams,
}: {
  readonly searchParams: Promise<DirectorySearchParams>;
}) {
  const access = await checkMemberZoneAccess("/app/students");
  if (!access.allowed) return null;

  const data = await loadDirectoryPage(access.data.viewer, await searchParams);
  if (!data.allowed) {
    return (
      <PermissionDenied
        whoCanSee="Members permitted by the current campus directory setting"
        action={
          <Link href="/app/students" className={buttonClasses("secondary", "sm")}>
            Back to your campus directory
          </Link>
        }
      />
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div>
        <p className="text-sm text-text-muted">Member Portal · Directory</p>
        <h1 className="text-2xl font-semibold">Students</h1>
        <p className="text-sm text-text-muted">
          {data.result.crossCampusAllowed
            ? "Browse verified active students across Mirai campuses."
            : "Browse verified active students on your campus."}
        </p>
      </div>

      <DirectoryView result={data.result} options={data.options} query={data.query} />
    </div>
  );
}
