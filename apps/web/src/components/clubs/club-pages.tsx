import Link from "next/link";
import { notFound } from "next/navigation";

import { NotFoundError, scopeFor } from "@campus-msot/core/authz";
import {
  getAdminClub,
  listAdminClubs,
  listClubCampuses,
  listClubCampusStudents,
  type ClubFields,
} from "@campus-msot/core/clubs";

import { ClubEditor, type ClubEditorInitial, type ClubStudentOption } from "./club-editor";

import { ExportMenu } from "@/components/exports/export-menu";
import { PermissionDenied } from "@/components/ui/feedback";
import { ReadOnlyRecord } from "@/components/ui/read-only-record";
import { StatusChip } from "@/components/ui/status-chip";
import { checkAdminZoneAccess, checkHqZoneAccess } from "@/lib/zone-guards";

export interface ClubAdminPageProps {
  readonly zone: "admin" | "hq";
  readonly id?: string;
  readonly newItem?: boolean;
}

export async function ClubAdminPage({ zone, id, newItem = false }: ClubAdminPageProps) {
  const access = zone === "hq" ? await checkHqZoneAccess() : await checkAdminZoneAccess();
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;

  const scope = await scopeFor(access.data.viewer, "events_clubs", newItem ? "write" : "read");
  const campuses = await listClubCampuses(scope);
  const base = `/${zone}/clubs`;

  if (!id && !newItem) {
    const rows = await listAdminClubs(scope);
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">Clubs</h1>
          <ExportMenu csvHref="/api/v1/exports/clubs.csv" />
          {zone === "admin" ? (
            <Link
              className="rounded-md bg-primary-solid px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-solid-hover"
              href={`${base}/new`}
            >
              New club
            </Link>
          ) : null}
        </div>

        {rows.length === 0 ? (
          <p className="text-sm text-text-muted">No clubs yet.</p>
        ) : (
          <ul className="space-y-3">
            {rows.map(
              ({ club: item, campusName, leadName, memberCount, creatorName, updaterName }) => (
                <li
                  key={item.id}
                  className="flex flex-col gap-2 rounded-card border border-border-subtle bg-card-bg p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      className="text-base font-semibold text-accent-text underline"
                      href={`${base}/${item.id}`}
                    >
                      {item.name}
                    </Link>
                    <div className="flex flex-wrap gap-2">
                      <StatusChip tone="info" size="sm">
                        {item.category}
                      </StatusChip>
                      <StatusChip tone="neutral" size="sm">
                        {campusName}
                      </StatusChip>
                      <StatusChip tone="neutral" size="sm">
                        {memberCount} {memberCount === 1 ? "member" : "members"}
                      </StatusChip>
                    </div>
                  </div>
                  <p className="text-sm text-text-muted">
                    /{item.slug}
                    {leadName ? ` · Lead: ${leadName}` : " · No lead assigned"}
                  </p>
                  <p className="text-xs text-text-muted">
                    Created by {creatorName} · Updated by {updaterName}
                  </p>
                </li>
              ),
            )}
          </ul>
        )}
      </div>
    );
  }

  const item = id
    ? await getAdminClub(scope, id).catch((error: unknown) => {
        if (error instanceof NotFoundError) notFound();
        throw error;
      })
    : null;

  if (zone === "hq") {
    if (!item) notFound();
    return (
      <div className="space-y-4">
        <Link className="text-sm text-accent-text underline" href={base}>
          ← All clubs
        </Link>
        <ReadOnlyRecord
          title={item.name}
          items={[
            ["Campus", campuses.find((c) => c.id === item.campusId)?.name ?? "Campus"],
            ["Category", item.category],
            ["Description", item.description],
            ["Mentors", item.mentors.map((m) => m.name).join(", ") || null],
            ["Created by", `${item.creatorName} · Updated by ${item.updaterName}`],
          ]}
        />
      </div>
    );
  }

  const studentEntries = await Promise.all(
    campuses.map(async (c) => [c.id, await listClubCampusStudents(scope, c.id)] as const),
  );
  const studentsByCampus: Record<string, readonly ClubStudentOption[]> =
    Object.fromEntries(studentEntries);

  const fields: ClubFields | undefined = item
    ? {
        slug: item.slug,
        name: item.name,
        category: item.category,
        description: item.description,
        logoUrl: item.logoUrl,
        leadStudentId: item.leadStudentId,
        mentors: item.mentors,
      }
    : undefined;

  const initial: ClubEditorInitial | undefined =
    item && fields
      ? {
          id: item.id,
          campusId: item.campusId,
          fields,
          creatorName: item.creatorName,
          updaterName: item.updaterName,
        }
      : undefined;

  return (
    <div className="space-y-4">
      <Link className="text-sm text-accent-text underline" href={base}>
        ← All clubs
      </Link>
      <ClubEditor
        zone={zone}
        {...(zone === "admin"
          ? { campusName: campuses[0]?.name ?? "Assigned campus", campusId: campuses[0]?.id }
          : {})}
        campuses={campuses}
        studentsByCampus={studentsByCampus}
        {...(initial ? { initial } : {})}
      />
    </div>
  );
}
