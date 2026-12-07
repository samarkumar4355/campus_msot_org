import Link from "next/link";
import { notFound } from "next/navigation";

import { NotFoundError, scopeFor } from "@campus-msot/core/authz";
import { listHqCampusOptions } from "@campus-msot/core/dal";
import {
  getAdminEvent,
  listAdminEventRows,
  EVENT_LIST,
  listEventCampuses,
  type EventFields,
} from "@campus-msot/core/events";

import { EventEditor, type EventEditorInitial } from "./event-editor";
import { EventTimeRange } from "./event-time";

import { ExportMenu } from "@/components/exports/export-menu";
import { PermissionDenied } from "@/components/ui/feedback";
import { ReadOnlyRecord } from "@/components/ui/read-only-record";
import { StatusChip } from "@/components/ui/status-chip";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { checkAdminZoneAccess, checkHqZoneAccess } from "@/lib/zone-guards";

export interface EventAdminPageProps {
  readonly zone: "admin" | "hq";
  readonly id?: string;
  readonly newItem?: boolean;
  readonly searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export async function EventAdminPage({
  zone,
  id,
  newItem = false,
  searchParams,
}: EventAdminPageProps) {
  const access = zone === "hq" ? await checkHqZoneAccess() : await checkAdminZoneAccess();
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;

  const scope = await scopeFor(access.data.viewer, "events_clubs", newItem ? "write" : "read");
  const campuses = await listEventCampuses(scope);
  const base = `/${zone}/events`;

  if (!id && !newItem) {
    const search = { ...(await searchParams) };
    if (zone === "hq" && search.campusId === undefined) {
      const selected = await readHqCampusFilter(await listHqCampusOptions(access.data.scope));
      if (selected) search.campusId = selected.id;
    }
    const query = EVENT_LIST.fromSearchParams(search);
    const rows = await listAdminEventRows(scope, query);
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">Events</h1>
          <div className="flex flex-wrap gap-2">
            <ExportMenu
              csvHref={`/api/v1/exports/events.csv?${EVENT_LIST.toSearchParams(query)}`}
              csvLabel="Export CSV"
            />
            {zone === "admin" ? (
              <Link
                className="rounded-md bg-primary-solid px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-solid-hover"
                href={`${base}/new`}
              >
                New event
              </Link>
            ) : null}
          </div>
        </div>

        {query.filters.upcoming ? <p>Upcoming events in the selected campus</p> : null}

        {rows.length === 0 ? (
          <p className="text-sm text-text-muted">No events yet.</p>
        ) : (
          <ul className="space-y-3">
            {rows.map(({ event: item, campusName, creator, updater }) => (
              <li
                key={item.id}
                className="flex flex-col gap-2 rounded-card border border-border-subtle bg-card-bg p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    className="text-base font-semibold text-accent-text underline"
                    href={`${base}/${item.id}`}
                  >
                    {item.title}
                  </Link>
                  <div className="flex flex-wrap gap-2">
                    <StatusChip
                      tone={item.visibility === "public" ? "success" : "neutral"}
                      size="sm"
                    >
                      {item.visibility}
                    </StatusChip>
                    <StatusChip tone="info" size="sm">
                      {item.campusId === null ? "Global" : (campusName ?? "Campus")}
                    </StatusChip>
                  </div>
                </div>
                <p className="text-sm text-text-muted">
                  /{item.slug} · {item.category}
                  {item.speakerName
                    ? ` · Speaker: ${item.speakerName}${item.speakerConsent ? " (consent)" : " (no public consent)"}`
                    : ""}
                </p>
                <EventTimeRange startsAt={item.startsAt} endsAt={item.endsAt} showLocal={false} />
                <p className="text-xs text-text-muted">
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
    ? await getAdminEvent(scope, id).catch((error: unknown) => {
        if (error instanceof NotFoundError) notFound();
        throw error;
      })
    : null;

  if (zone === "hq") {
    if (!item) notFound();
    return (
      <div className="space-y-4">
        <Link className="text-sm text-accent-text underline" href={base}>
          ← All events
        </Link>
        <ReadOnlyRecord
          title={item.title}
          items={[
            ["Campus", campuses.find((c) => c.id === item.campusId)?.name ?? "All campuses"],
            ["Category", item.category],
            ["Visibility", item.visibility],
            [
              "Starts",
              <EventTimeRange
                key="t"
                startsAt={item.startsAt}
                endsAt={item.endsAt}
                showLocal={false}
              />,
            ],
            ["Speaker", item.speakerName],
            ["Description", item.descriptionMd],
            ["Created by", `${item.creatorName} · Updated by ${item.updaterName}`],
          ]}
        />
      </div>
    );
  }

  const fields: EventFields | undefined = item
    ? {
        slug: item.slug,
        title: item.title,
        descriptionMd: item.descriptionMd,
        posterUrl: item.posterUrl,
        registrationUrl: item.registrationUrl,
        startsAt: item.startsAt,
        endsAt: item.endsAt,
        category: item.category,
        visibility: item.visibility,
        speakerName: item.speakerName,
        speakerConsent: item.speakerConsent,
      }
    : undefined;

  const initial: EventEditorInitial | undefined =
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
        ← All events
      </Link>
      <EventEditor
        zone={zone}
        {...(zone === "admin"
          ? { campusName: campuses[0]?.name ?? "Assigned campus", campusId: campuses[0]?.id }
          : {})}
        campuses={campuses}
        {...(initial ? { initial } : {})}
      />
    </div>
  );
}
