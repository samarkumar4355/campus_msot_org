import Link from "next/link";
import { notFound } from "next/navigation";

import { ANONYMOUS_VIEWER, scopeFor } from "@campus-msot/core/authz";
import { getPublicEventBySlug } from "@campus-msot/core/events";

import type { Metadata } from "next";

import { EventTimeRange } from "@/components/events/event-time";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { StatusChip } from "@/components/ui/status-chip";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const dynamic = "force-dynamic";

interface Props {
  readonly params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const scope = await scopeFor(ANONYMOUS_VIEWER, "public", "read");
  const item = await getPublicEventBySlug(scope, slug);
  if (!item) {
    return { title: "Event not found" };
  }
  return {
    title: item.title,
    description: item.descriptionMd.slice(0, 160),
  };
}

export default async function PublicEventDetailPage({ params }: Props) {
  await enforceSuperAdminMfaSetup();
  const { slug } = await params;

  const scope = await scopeFor(ANONYMOUS_VIEWER, "public", "read");
  const item = await getPublicEventBySlug(scope, slug);
  if (!item) {
    notFound();
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 py-6">
      <Link href="/events" className="text-sm text-accent-text underline">
        ← Back to Public Events
      </Link>

      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip tone="info" size="sm">
            {item.category}
          </StatusChip>
          {item.speakerName ? (
            <span className="text-sm text-text-muted">Speaker: {item.speakerName}</span>
          ) : null}
        </div>
        <h1 className="text-3xl font-semibold">{item.title}</h1>
        <EventTimeRange startsAt={item.startsAt} endsAt={item.endsAt} />
      </header>

      <section className="space-y-4 rounded-card border border-border-subtle bg-card-bg p-5">
        <h2 className="text-base font-semibold">About this event</h2>
        <p className="whitespace-pre-line text-sm text-foreground">{item.descriptionMd}</p>

        {item.posterUrl ? (
          <p className="text-sm">
            Poster: <SafeExternalLink href={item.posterUrl}>Open poster</SafeExternalLink>
          </p>
        ) : null}

        <div className="pt-2">
          <SafeExternalLink href={item.registrationUrl}>Register for event</SafeExternalLink>
        </div>
      </section>
    </div>
  );
}
