import Link from "next/link";
import { notFound } from "next/navigation";

import type { Metadata } from "next";

import { ImportJobView } from "@/components/imports/import-job-view";
import { buttonClasses } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { loadImportJobPage } from "@/lib/imports-page";
import { getServerViewer } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Import Preview · Campus Admin",
  robots: { index: false, follow: false },
};

export default async function ImportJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ jobId: string }>;
  searchParams: Promise<{ action?: string; page?: string; saved?: string; emails?: string }>;
}) {
  const viewer = await getServerViewer();
  const { jobId } = await params;
  const query = await searchParams;

  const data = await loadImportJobPage(viewer, "admin", jobId, query);
  if (data.status === "not_found") notFound();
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
    <ImportJobView
      zone="admin"
      job={data.job}
      rows={data.rows}
      total={data.total}
      page={data.page}
      pageSize={data.pageSize}
      action={data.action}
      saved={query.saved}
      emails={query.emails}
    />
  );
}
