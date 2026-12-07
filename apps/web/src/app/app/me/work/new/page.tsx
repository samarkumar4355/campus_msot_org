import Link from "next/link";
import { notFound } from "next/navigation";

import type { Metadata } from "next";

import { PermissionDenied } from "@/components/ui/feedback";
import { WorkForm } from "@/components/work/work-form";
import { WORK_KINDS, isWorkKind } from "@/lib/work-fields";
import { loadOwnWork } from "@/lib/work-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = { title: "Add work", robots: { index: false, follow: false } };
export default async function NewWorkPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string }>;
}) {
  const access = await checkMemberZoneAccess("/app/me/work/new");
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const kind = (await searchParams).kind ?? "project";
  if (!isWorkKind(kind)) notFound();
  const projects = (await loadOwnWork(access.data.viewer)).filter(
    (item) => item.kind === "project",
  );
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Link className="text-accent-text underline" href="/app/me/work">
        Back to My Work
      </Link>
      <h1 className="text-2xl font-semibold">Add {WORK_KINDS[kind].toLowerCase()}</h1>
      <nav aria-label="Choose work kind" className="flex flex-wrap gap-3">
        {Object.entries(WORK_KINDS).map(([key, label]) => (
          <Link
            key={key}
            aria-current={kind === key ? "page" : undefined}
            className="rounded-control border border-border-subtle px-3 py-2 aria-[current=page]:bg-surface-sunken"
            href={`/app/me/work/new?kind=${key}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      <WorkForm key={kind} kind={kind} mode="new" projects={projects} />
    </div>
  );
}
