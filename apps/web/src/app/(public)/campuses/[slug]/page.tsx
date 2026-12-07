import Link from "next/link";
import { notFound } from "next/navigation";

import { ANONYMOUS_VIEWER, scopeFor } from "@campus-msot/core/authz";
import { getPublicCampusBySlug } from "@campus-msot/core/dal";

import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export default async function PublicCampusPage({ params }: { params: Promise<{ slug: string }> }) {
  await enforceSuperAdminMfaSetup();
  const { slug } = await params;

  const scope = await scopeFor(ANONYMOUS_VIEWER, "campus_public", "read");
  const campus = await getPublicCampusBySlug(scope, slug);
  if (!campus) {
    notFound();
  }

  const title = String(campus.displayLabel ?? campus.name ?? slug);
  const location = [campus.city, campus.state].filter(Boolean).join(", ");

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4 py-6">
      <Link href="/" className="text-sm text-accent-text underline">
        ← Back to Campus MSOT
      </Link>
      <p className="text-sm font-medium tracking-wide text-accent-text uppercase">Mirai Campus</p>
      <h1 className="text-3xl font-semibold">{title}</h1>
      {campus.displayLabel && campus.name && campus.displayLabel !== campus.name ? (
        <p className="text-sm text-text-muted">Official name: {String(campus.name)}</p>
      ) : null}
      {location ? <p className="text-base text-text-muted">{location}</p> : null}
      <section className="rounded-card border border-border-subtle bg-card-bg p-5">
        <h2 className="mb-2 text-base font-semibold">About this campus</h2>
        <p className="text-sm text-text-muted">
          {campus.description
            ? String(campus.description)
            : "Campus profile details will be published here."}
        </p>
      </section>
    </div>
  );
}
