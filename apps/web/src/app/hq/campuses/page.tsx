import { listHqCampuses, listHqCampusOptions } from "@campus-msot/core/dal";

import { CampusForm } from "./campus-forms";
import { CampusTable } from "./campus-table";

import type { Metadata } from "next";

import { ExportMenu } from "@/components/exports/export-menu";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Campuses · Mirai HQ",
  robots: { index: false, follow: false },
};

export default async function HqCampusesPage() {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const { scope } = access.data;

  // The campus selector only narrows the list (DS-5); the scope stays global.
  const selected = await readHqCampusFilter(await listHqCampusOptions(scope));
  const campuses = await listHqCampuses(scope, { campusId: selected?.id ?? null });

  return (
    <div className="flex flex-col gap-8">
      <div>
        <p className="text-sm text-text-muted">Mirai HQ · Structure</p>
        <h1 className="text-2xl font-semibold">Campuses</h1>
        <p className="text-sm text-text-muted">
          Campuses, academic sessions, batches and sections are data: adding a campus needs no
          deployment. Archived campuses are read-only and hidden from selectors.
        </p>
      </div>

      <ExportMenu
        csvHref={`/api/v1/exports/campuses.csv${selected ? `?campusId=${selected.id}` : ""}`}
      />
      <section aria-labelledby="campus-list-heading" className="flex flex-col gap-3">
        <h2 id="campus-list-heading" className="text-xl font-semibold">
          All campuses{selected ? ` · filtered to ${selected.label}` : ""}
        </h2>
        <CampusTable
          filtered={selected !== null}
          rows={campuses.map((c) => ({
            id: c.id,
            slug: c.slug,
            label: c.displayLabel ?? c.name,
            location: [c.city, c.state].filter(Boolean).join(", "),
            status: c.status,
            studentCount: c.studentCount,
            activeStudentCount: c.activeStudentCount,
            activeAdminCount: c.activeAdminCount,
          }))}
        />
      </section>

      <section
        aria-labelledby="campus-new-heading"
        className="flex flex-col gap-4 rounded-card border border-border-subtle bg-card-bg p-5"
      >
        <div>
          <h2 id="campus-new-heading" className="text-xl font-semibold">
            Add a campus
          </h2>
          <p className="text-sm text-text-muted">
            After creating it, add batches, sections and the year-of-study map on the campus page.
          </p>
        </div>
        <CampusForm />
      </section>
    </div>
  );
}
