import Link from "next/link";
import { notFound } from "next/navigation";

import { getAcademicRecord } from "@campus-msot/core/academics";
import { scopeFor, NotFoundError } from "@campus-msot/core/authz";
import { getStudentCodingDetail } from "@campus-msot/core/dal";
import { getOssDetail } from "@campus-msot/core/oss";
import { getStaffStudentReadiness } from "@campus-msot/core/scoring";
import { listVerification } from "@campus-msot/core/verification";

import type { Metadata } from "next";

import { AcademicRecord } from "@/components/academics/academic-record";
import { OssDetailView } from "@/components/oss/views";
import { StaffReadinessDetailPanel } from "@/components/readiness/staff-readiness-detail";
import { StudentCodingPanel } from "@/components/students/student-coding-panel";
import { StudentDetailViewShell } from "@/components/students/student-detail-view";
import { buttonClasses } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { StudentWorkPanel } from "@/components/work/student-work-panel";
import { STUDENT_DETAIL_TABS, type StudentDetailTab } from "@/lib/student-detail-tabs";
import { loadAdminStudentDetailPage } from "@/lib/students-list";
import { getServerViewer } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Student Detail · Campus Admin",
  robots: { index: false, follow: false },
};

export default async function AdminStudentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; saved?: string }>;
}) {
  const viewer = await getServerViewer();
  const { id } = await params;
  const query = await searchParams;

  const result = await loadAdminStudentDetailPage(viewer, id);
  if (result.status === "not_found") notFound();
  if (result.status === "denied") {
    return (
      <PermissionDenied
        whoCanSee={result.whoCanSee}
        action={
          <Link href={result.backHref} className={buttonClasses("secondary", "sm")}>
            Go back
          </Link>
        }
      />
    );
  }

  const initialTab: StudentDetailTab =
    STUDENT_DETAIL_TABS.find((tab) => tab === query.tab) ?? "profile";
  const work = await listVerification(await scopeFor(viewer, "work_items", "read"), {
    student: id,
    status: "all",
  });
  const coding = await getStudentCodingDetail(await scopeFor(viewer, "leaderboards", "read"), id);
  const academic = await getAcademicRecord(await scopeFor(viewer, "academics", "read"), id);
  const readiness = await getStaffStudentReadiness(await scopeFor(viewer, "readiness", "read"), id);

  let oss: Awaited<ReturnType<typeof getOssDetail>> | null = null;
  try {
    oss = await getOssDetail(await scopeFor(viewer, "open_source", "read"), id);
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
  }
  return (
    <StudentDetailViewShell
      mode="admin"
      audience={result.audience}
      detail={result.detail}
      activity={result.activity}
      batches={result.batches}
      transferTargets={[]}
      handles={result.handles}
      handleConflicts={result.handleConflicts}
      isSelf={result.isSelf}
      codingPanel={<StudentCodingPanel cards={coding} />}
      readinessPanel={<StaffReadinessDetailPanel detail={readiness} hq={false} />}
      academicPanel={academic ? <AcademicRecord record={academic} /> : null}
      openSourcePanel={
        oss ? <OssDetailView data={oss} zone="admin" /> : <p>No active GitHub enrolment.</p>
      }
      workPanels={{
        work: (
          <StudentWorkPanel
            rows={work.filter((row) => !["achievement", "certificate"].includes(row.kind))}
            zone="admin"
          />
        ),
        achievements: (
          <StudentWorkPanel rows={work.filter((row) => row.kind === "achievement")} zone="admin" />
        ),
        certificates: (
          <StudentWorkPanel rows={work.filter((row) => row.kind === "certificate")} zone="admin" />
        ),
      }}
      initialTab={initialTab}
      savedKey={query.saved}
    />
  );
}
