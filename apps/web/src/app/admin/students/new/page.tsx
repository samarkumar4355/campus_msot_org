import Link from "next/link";

import { listCampusBatchesWithSections } from "@campus-msot/core/dal";

import type { Metadata } from "next";

import { StudentCreateForm } from "@/components/students/student-create-form";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Add Student · Campus Admin",
  robots: { index: false, follow: false },
};

export default async function AdminNewStudentPage() {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;

  const { scope, campusName } = access.data;
  const batches = await listCampusBatchesWithSections(scope);
  const canEditPhone = scope.audience === "campus_admin_staff" || scope.audience === "super_admin";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-text-muted">
          <Link href="/admin/students" className="underline">
            Students
          </Link>{" "}
          / Add student
        </p>
        <h1 className="text-2xl font-semibold">Add student · {campusName}</h1>
        <p className="text-sm text-text-muted">
          Creates an invited student record with an active enrolment in your campus.
        </p>
      </div>

      <section className="rounded-card border border-border-subtle bg-card-bg p-5">
        <StudentCreateForm
          mode="admin"
          campuses={[]}
          defaultCampusId={null}
          batches={batches}
          canEditPhone={canEditPhone}
        />
      </section>
    </div>
  );
}
