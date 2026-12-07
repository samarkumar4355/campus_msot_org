import Link from "next/link";

import type { Metadata } from "next";

import { ImportUploadForm } from "@/components/imports/import-forms";
import { ImportUploadView } from "@/components/imports/import-upload-view";
import { buttonClasses } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { loadImportUploadPage } from "@/lib/imports-page";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Import Students · Campus Admin",
  robots: { index: false, follow: false },
};

export default async function AdminStudentImportPage() {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const { viewer, campusName } = access.data;

  const data = await loadImportUploadPage(viewer, "admin");
  if (data.status === "denied") {
    return (
      <PermissionDenied
        whoCanSee={data.whoCanSee}
        action={
          <Link href={data.backHref} className={buttonClasses("secondary", "sm")}>
            Go back
          </Link>
        }
      />
    );
  }
  return (
    <ImportUploadView
      zone="admin"
      title={`Import students · ${campusName}`}
      form={<ImportUploadForm zone="admin" campuses={[]} defaultCampusId={null} />}
      recent={data.recent}
      canUsePhone={data.audience === "campus_admin_staff"}
    />
  );
}
