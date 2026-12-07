import Link from "next/link";

import { listCampusBatchesWithSections, listHqCampusOptions } from "@campus-msot/core/dal";

import type { Metadata } from "next";

import { StudentCreateForm } from "@/components/students/student-create-form";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Add Student · Mirai HQ",
  robots: { index: false, follow: false },
};

export default async function HqNewStudentPage() {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;

  const { scope } = access.data;
  const [options, batches] = await Promise.all([
    listHqCampusOptions(scope),
    listCampusBatchesWithSections(scope),
  ]);
  const selected = await readHqCampusFilter(options);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-text-muted">
          <Link href="/hq/students" className="underline">
            Students
          </Link>{" "}
          / Add student
        </p>
        <h1 className="text-2xl font-semibold">Add student · Mirai HQ</h1>
        <p className="text-sm text-text-muted">
          Choose the target campus, batch and section. Creates an invited student record with an
          active enrolment.
        </p>
      </div>

      <section className="rounded-card border border-border-subtle bg-card-bg p-5">
        <StudentCreateForm
          mode="hq"
          campuses={options
            .filter((o) => o.status === "active")
            .map((o) => ({ id: o.id, label: o.label }))}
          defaultCampusId={selected?.id ?? null}
          batches={batches}
          canEditPhone
        />
      </section>
    </div>
  );
}
