import Link from "next/link";
import { Suspense } from "react";

import type { Metadata } from "next";

import { StudentListView } from "@/components/students/student-list-view";
import { buttonClasses } from "@/components/ui/button";
import { LoadingRegion, PermissionDenied, Skeleton, SkeletonText } from "@/components/ui/feedback";
import { loadAdminStudentsPage } from "@/lib/students-list";
import { getServerViewer } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Students · Campus Admin",
  robots: { index: false, follow: false },
};

export default async function AdminStudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const viewer = await getServerViewer();
  const params = await searchParams;
  const data = await loadAdminStudentsPage(viewer, params);

  if (!data.allowed) {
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
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-text-muted">Campus Admin · Roster</p>
          <h1 className="text-2xl font-semibold">Students · {data.campusName}</h1>
          <p className="text-sm text-text-muted">
            Active and invited students in your campus. Use the Activation status filter to inspect
            deactivated, graduated or transferred records.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/students/import" className={buttonClasses("secondary", "sm")}>
            Import CSV
          </Link>
          <Link href="/admin/students/new" className={buttonClasses("primary", "sm")}>
            Add student
          </Link>
        </div>
      </div>

      <Suspense
        fallback={
          <LoadingRegion label="Students table" className="flex flex-col gap-3">
            <Skeleton className="h-10 w-64" />
            <SkeletonText lines={6} />
          </LoadingRegion>
        }
      >
        <StudentListView
          mode="admin"
          audience={data.audience}
          rows={data.result.rows}
          total={data.result.total}
          filterOptions={data.filterOptions}
          initialQuery={data.query}
          selectedCampusLabel={null}
        />
      </Suspense>
    </div>
  );
}
