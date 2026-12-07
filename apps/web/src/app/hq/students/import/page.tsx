import Link from "next/link";

import { listHqCampusOptions } from "@campus-msot/core/dal";

import type { Metadata } from "next";

import { ImportUploadForm } from "@/components/imports/import-forms";
import { ImportUploadView } from "@/components/imports/import-upload-view";
import { buttonClasses } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { loadImportUploadPage } from "@/lib/imports-page";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Import Students · Mirai HQ",
  robots: { index: false, follow: false },
};

export default async function HqStudentImportPage() {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const { viewer, scope } = access.data;

  const options = await listHqCampusOptions(scope);
  const selected = await readHqCampusFilter(options);
  const data = await loadImportUploadPage(viewer, "hq", { campusId: selected?.id ?? null });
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
      campusId={selected?.id}
      zone="hq"
      title="Import students · Mirai HQ"
      form={
        <ImportUploadForm
          zone="hq"
          campuses={options
            .filter((o) => o.status === "active")
            .map((o) => ({ id: o.id, label: o.label }))}
          defaultCampusId={selected?.status === "active" ? selected.id : null}
        />
      }
      recent={data.recent}
      canUsePhone
    />
  );
}
