import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";

import type { Metadata } from "next";

import { StudentListView } from "@/components/students/student-list-view";
import { buttonClasses } from "@/components/ui/button";
import { LoadingRegion, PermissionDenied, Skeleton, SkeletonText } from "@/components/ui/feedback";
import { HQ_CAMPUS_COOKIE } from "@/lib/hq-campus-filter";
import { loadHqStudentsPage } from "@/lib/students-list";
import { getServerViewer } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Students · Mirai HQ",
  robots: { index: false, follow: false },
};

export default async function HqStudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const viewer = await getServerViewer();
  const params = await searchParams;
  const hqCampusCookieId = (await cookies()).get(HQ_CAMPUS_COOKIE)?.value ?? null;
  const data = await loadHqStudentsPage(viewer, params, { hqCampusCookieId });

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
          <p className="text-sm text-text-muted">Mirai HQ · Roster</p>
          <h1 className="text-2xl font-semibold">
            Students{data.campusName ? ` · ${data.campusName}` : " · All campuses"}
          </h1>
          <p className="text-sm text-text-muted">
            Students across Mirai campuses. Use the top-bar campus filter to narrow to one campus,
            or the Activation status filter to view deactivated records.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/hq/students/import" className={buttonClasses("secondary", "sm")}>
            Import CSV
          </Link>
          <Link href="/hq/students/new" className={buttonClasses("primary", "sm")}>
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
          mode="hq"
          audience={data.audience}
          rows={data.result.rows}
          total={data.result.total}
          filterOptions={data.filterOptions}
          campusOptions={data.campusOptions}
          initialQuery={data.query}
          selectedCampusLabel={data.campusName}
        />
      </Suspense>
    </div>
  );
}
