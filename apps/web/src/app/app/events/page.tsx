import Link from "next/link";

import { scopeFor } from "@campus-msot/core/authz";
import { EVENT_CATEGORIES, listMemberEvents, type EventCategory } from "@campus-msot/core/events";

import type { Metadata } from "next";

import { EventTimeRange } from "@/components/events/event-time";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { StatusChip } from "@/components/ui/status-chip";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Events",
  robots: { index: false, follow: false },
};

function parseCategory(raw: string | string[] | undefined): EventCategory | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return EVENT_CATEGORIES.includes(value as EventCategory) ? (value as EventCategory) : undefined;
}

export default async function MemberEventsPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ category?: string | string[] }>;
}) {
  const access = await checkMemberZoneAccess("/app/events");
  if (!access.allowed) return null;

  const params = await searchParams;
  const category = parseCategory(params.category);
  const scope = await scopeFor(access.data.viewer, "events_clubs", "read", {
    studentContext: true,
  });
  const events = await listMemberEvents(access.data.viewer, scope, category ? { category } : {});

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="space-y-1">
        <p className="text-sm text-text-muted">Member Portal</p>
        <h1 className="text-2xl font-semibold">Campus &amp; Global Events</h1>
        <p className="text-sm text-text-muted">
          Events for your campus and global Mirai programmes, ordered with upcoming events first.
        </p>
      </header>

      <nav aria-label="Event categories" className="flex flex-wrap gap-2">
        <Link
          href="/app/events"
          className={`rounded-control border px-3 py-1.5 text-sm ${
            !category
              ? "border-border-strong bg-surface-sunken font-medium text-foreground"
              : "border-border-subtle text-text-muted hover:text-foreground"
          }`}
        >
          All
        </Link>
        {EVENT_CATEGORIES.map((item) => (
          <Link
            key={item}
            href={`/app/events?category=${encodeURIComponent(item)}`}
            className={`rounded-control border px-3 py-1.5 text-sm capitalize ${
              category === item
                ? "border-border-strong bg-surface-sunken font-medium text-foreground"
                : "border-border-subtle text-text-muted hover:text-foreground"
            }`}
          >
            {item}
          </Link>
        ))}
      </nav>

      {events.length === 0 ? (
        <p className="rounded-card border border-border-subtle bg-card-bg p-5 text-sm text-text-muted">
          No events scheduled for your campus right now.
        </p>
      ) : (
        <ul className="space-y-4">
          {events.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-card border border-border-subtle bg-card-bg p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusChip tone="info" size="sm">
                    {item.category}
                  </StatusChip>
                  <StatusChip tone={item.isGlobal ? "success" : "neutral"} size="sm">
                    {item.isGlobal ? "Global" : (item.campusName ?? "Campus")}
                  </StatusChip>
                  <StatusChip tone="neutral" size="sm">
                    {item.visibility === "public" ? "Public" : "Members only"}
                  </StatusChip>
                </div>
                {item.speakerName ? (
                  <span className="text-xs text-text-muted">Speaker: {item.speakerName}</span>
                ) : null}
              </div>

              <h2 className="text-lg font-semibold">{item.title}</h2>
              <EventTimeRange startsAt={item.startsAt} endsAt={item.endsAt} />
              <p className="whitespace-pre-line text-sm text-text-muted">{item.descriptionMd}</p>

              <div className="flex flex-wrap items-center gap-4 pt-1 text-sm">
                <SafeExternalLink href={item.registrationUrl}>Register</SafeExternalLink>
                {item.posterUrl ? (
                  <SafeExternalLink href={item.posterUrl}>Open poster</SafeExternalLink>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
