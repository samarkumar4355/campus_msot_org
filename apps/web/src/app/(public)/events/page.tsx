import Link from "next/link";

import { ANONYMOUS_VIEWER, scopeFor } from "@campus-msot/core/authz";
import { EVENT_CATEGORIES, listPublicEvents, type EventCategory } from "@campus-msot/core/events";

import type { Metadata } from "next";

import { EventTimeRange } from "@/components/events/event-time";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { StatusChip } from "@/components/ui/status-chip";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Events",
  description:
    "Public webinars, open contests, and programmes hosted by Mirai School of Technology.",
};

function parseCategory(raw: string | string[] | undefined): EventCategory | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return EVENT_CATEGORIES.includes(value as EventCategory) ? (value as EventCategory) : undefined;
}

export default async function PublicEventsPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ category?: string | string[] }>;
}) {
  await enforceSuperAdminMfaSetup();
  const params = await searchParams;
  const category = parseCategory(params.category);

  const scope = await scopeFor(ANONYMOUS_VIEWER, "public", "read");
  const events = await listPublicEvents(scope, category ? { category } : {});
  const now = new Date();
  const upcoming = events.filter((item) => item.endsAt >= now);
  const past = events.filter((item) => item.endsAt < now).reverse();

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-8 py-6">
      <header className="space-y-2">
        <p className="text-sm font-medium tracking-wide text-accent-text uppercase">
          Mirai School of Technology
        </p>
        <h1 className="text-3xl font-semibold">Public Events</h1>
        <p className="max-w-prose text-sm text-text-muted">
          Open webinars, contests, and public programmes. Campus-only events are available to
          signed-in students inside the Member Portal.
        </p>
      </header>

      <nav aria-label="Event categories" className="flex flex-wrap gap-2">
        <Link
          href="/events"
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
            href={`/events?category=${encodeURIComponent(item)}`}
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
        <section className="rounded-card border border-border-subtle bg-card-bg p-6">
          <p className="text-sm text-text-muted">
            No public events match this filter right now. Check back soon for upcoming webinars and
            programmes.
          </p>
        </section>
      ) : (
        <>
          {upcoming.length > 0 && (
            <section aria-labelledby="upcoming-events-heading" className="space-y-4">
              <h2 id="upcoming-events-heading" className="text-xl font-semibold">
                Upcoming events
              </h2>
              <ul className="grid gap-4 sm:grid-cols-2">
                {upcoming.map((item) => (
                  <li
                    key={item.slug}
                    className="flex flex-col justify-between gap-4 rounded-card border border-border-subtle bg-card-bg p-5"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StatusChip tone="info" size="sm">
                          {item.category}
                        </StatusChip>
                        {item.speakerName ? (
                          <span className="text-xs text-text-muted">
                            Speaker: {item.speakerName}
                          </span>
                        ) : null}
                      </div>
                      <h3 className="text-lg font-semibold">
                        <Link
                          href={`/events/${encodeURIComponent(item.slug)}`}
                          className="text-foreground underline decoration-border-strong underline-offset-4 hover:text-accent-text"
                        >
                          {item.title}
                        </Link>
                      </h3>
                      <EventTimeRange startsAt={item.startsAt} endsAt={item.endsAt} />
                      <p className="line-clamp-3 text-sm text-text-muted">{item.descriptionMd}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3 text-sm">
                      <Link
                        href={`/events/${encodeURIComponent(item.slug)}`}
                        className="font-medium text-accent-text underline"
                      >
                        View details
                      </Link>
                      <SafeExternalLink href={item.registrationUrl}>Register</SafeExternalLink>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {past.length > 0 && (
            <section aria-labelledby="past-events-heading" className="space-y-4">
              <h2 id="past-events-heading" className="text-xl font-semibold">
                Past events
              </h2>
              <ul className="grid gap-4 sm:grid-cols-2">
                {past.map((item) => (
                  <li
                    key={item.slug}
                    className="flex flex-col justify-between gap-4 rounded-card border border-border-subtle bg-card-bg p-5"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StatusChip tone="neutral" size="sm">
                          {item.category}
                        </StatusChip>
                        {item.speakerName ? (
                          <span className="text-xs text-text-muted">
                            Speaker: {item.speakerName}
                          </span>
                        ) : null}
                      </div>
                      <h3 className="text-lg font-semibold">
                        <Link
                          href={`/events/${encodeURIComponent(item.slug)}`}
                          className="text-foreground underline decoration-border-strong underline-offset-4 hover:text-accent-text"
                        >
                          {item.title}
                        </Link>
                      </h3>
                      <EventTimeRange startsAt={item.startsAt} endsAt={item.endsAt} />
                      <p className="line-clamp-3 text-sm text-text-muted">{item.descriptionMd}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3 text-sm">
                      <Link
                        href={`/events/${encodeURIComponent(item.slug)}`}
                        className="font-medium text-accent-text underline"
                      >
                        View details
                      </Link>
                      <SafeExternalLink href={item.registrationUrl}>Event link</SafeExternalLink>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
