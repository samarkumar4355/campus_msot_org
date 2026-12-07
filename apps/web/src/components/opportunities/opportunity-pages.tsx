import Link from "next/link";
import { notFound } from "next/navigation";

import { NotFoundError, scopeFor } from "@campus-msot/core/authz";
import { listHqCampusOptions } from "@campus-msot/core/dal";
import {
  getAdminOpportunity,
  listAdminOpportunityRows,
  OPPORTUNITY_LIST,
  listOpportunityCampuses,
  type OpportunityFields,
} from "@campus-msot/core/opportunities";

import { OpportunityEditor, type OpportunityEditorInitial } from "./opportunity-editor";

import { ExportMenu } from "@/components/exports/export-menu";
import { PermissionDenied } from "@/components/ui/feedback";
import { ReadOnlyRecord } from "@/components/ui/read-only-record";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { checkAdminZoneAccess, checkHqZoneAccess } from "@/lib/zone-guards";

export interface OpportunityPageProps {
  readonly zone: "admin" | "hq";
  readonly id?: string;
  readonly newItem?: boolean;
  readonly searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export async function OpportunityPage({
  zone,
  id,
  newItem = false,
  searchParams,
}: OpportunityPageProps) {
  const access = zone === "hq" ? await checkHqZoneAccess() : await checkAdminZoneAccess();
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const scope = await scopeFor(access.data.viewer, "opportunities", newItem ? "write" : "read");
  const campuses = await listOpportunityCampuses(scope);
  const base = `/${zone}/opportunities`;
  if (!id && !newItem) {
    const search = { ...(await searchParams) };
    if (zone === "hq" && search.campusId === undefined) {
      const selected = await readHqCampusFilter(await listHqCampusOptions(access.data.scope));
      if (selected) search.campusId = selected.id;
    }
    const query = OPPORTUNITY_LIST.fromSearchParams(search);
    const rows = await listAdminOpportunityRows(scope, query);
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">Opportunities</h1>
          <div className="flex flex-wrap gap-2">
            <ExportMenu
              csvHref={`/api/v1/exports/opportunities.csv?${OPPORTUNITY_LIST.toSearchParams(query)}`}
              csvLabel="Export CSV"
            />
            {zone === "admin" ? (
              <Link className="rounded-md border px-4 py-2" href={`${base}/new`}>
                New listing
              </Link>
            ) : null}
          </div>
        </div>
        {query.filters.deadlineWithinDays ? (
          <p>Published deadlines within {query.filters.deadlineWithinDays} days</p>
        ) : null}
        {rows.length === 0 ? (
          <p>No listings yet.</p>
        ) : (
          <ul className="space-y-3">
            {rows.map(({ opportunity: item, creator, updater }) => (
              <li key={item.id} className="rounded-md border p-4">
                <Link className="font-semibold underline" href={`${base}/${item.id}`}>
                  {item.title}
                </Link>
                <p className="text-sm">
                  {item.organiser} · {item.category} · {item.publishStatus} · {item.lifecycleStatus}{" "}
                  ·{" "}
                  {item.targetsAll
                    ? "All campuses"
                    : item.ownerScope === "campus"
                      ? "Own campus"
                      : "Selected campuses"}
                </p>
                {item.needsReview && (
                  <p className="mt-1 text-sm font-semibold" role="status">
                    Review needed · no deadline after 60 days
                  </p>
                )}
                <p className="text-sm">
                  Created by {creator} · Updated by {updater}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  const item = id
    ? await getAdminOpportunity(scope, id).catch((error: unknown) => {
        if (error instanceof NotFoundError) notFound();
        throw error;
      })
    : null;
  if (zone === "hq") {
    if (!item) notFound();
    return (
      <div className="space-y-4">
        <Link className="underline" href={base}>
          ← All opportunities
        </Link>
        <ReadOnlyRecord
          title={item.title}
          items={[
            ["Organiser", item.organiser],
            ["Category", item.category],
            ["Status", item.publishStatus],
            ["Mode", item.mode],
            ["Apply link", item.applyUrl],
            ["Description", item.descriptionMd],
            ["Created by", `${item.creatorName} · Updated by ${item.updaterName}`],
          ]}
        />
      </div>
    );
  }
  const fields: OpportunityFields | undefined = item
    ? {
        category: item.category,
        subcategory: item.subcategory,
        title: item.title,
        organiser: item.organiser,
        descriptionMd: item.descriptionMd,
        applyUrl: item.applyUrl,
        sourceUrl: item.sourceUrl,
        mode: item.mode,
        locations: item.locations,
        isPaid: item.isPaid,
        compMin: item.compMin === null ? null : Number(item.compMin),
        compMax: item.compMax === null ? null : Number(item.compMax),
        currency: item.currency,
        compPeriod: item.compPeriod,
        opensAt: item.opensAt,
        deadlineAt: item.deadlineAt,
        deadlineTz: item.deadlineTz,
        startsOn: item.startsOn,
        endsOn: item.endsOn,
        eligYears: item.eligYears,
        eligDegrees: item.eligDegrees,
        eligBranches: item.eligBranches,
        eligMinAge: item.eligMinAge,
        eligMaxAge: item.eligMaxAge,
        eligGender: item.eligGender,
        eligGenderNote: item.eligGenderNote,
        eligRegions: item.eligRegions,
        experienceLevel: item.experienceLevel,
        skills: item.skills,
        requiredDocuments: item.requiredDocuments,
        eligibilityNotes: item.eligibilityNotes,
        contact: item.contact,
        bannerUrl: item.bannerUrl,
      }
    : undefined;
  const initial: OpportunityEditorInitial | undefined =
    item && fields
      ? {
          id: item.id,
          fields,
          targetCampusIds: item.targetCampusIds,
          targetsAll: item.targetsAll,
          publishStatus: item.publishStatus,
          creatorName: item.creatorName,
          updaterName: item.updaterName,
          ownerCampusId: item.ownerCampusId,
          ownerScope: item.ownerScope,
        }
      : undefined;
  return (
    <div className="space-y-4">
      <Link className="underline" href={base}>
        ← All opportunities
      </Link>
      {item?.needsReview && (
        <p className="rounded-md border px-3 py-2 text-sm font-semibold" role="status">
          Review needed · no deadline after 60 days
        </p>
      )}
      <OpportunityEditor
        zone={zone}
        {...(zone === "admin" ? { campusName: "Assigned campus", campusId: campuses[0]?.id } : {})}
        campuses={campuses}
        {...(initial ? { initial } : {})}
      />
    </div>
  );
}
