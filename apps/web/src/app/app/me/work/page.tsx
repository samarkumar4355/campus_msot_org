import Link from "next/link";
import { Suspense } from "react";

import type { AuthenticatedViewer } from "@campus-msot/core/authz";
import type { Metadata } from "next";

import { EmptyState, PermissionDenied } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { WorkLoading } from "@/components/work/list-loading";
import { WORK_KINDS, WORK_STATUSES, isWorkKind } from "@/lib/work-fields";
import { loadOwnWork } from "@/lib/work-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = { title: "My Work", robots: { index: false, follow: false } };
// No approval step: submitted work is published (and counted) straight away.
const groups = [
  { label: "Published", statuses: ["verified", "pending", "correction_pending"] },
  { label: "Drafts", statuses: ["draft", "rejected"] },
];
export default async function MyWorkPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; deleted?: string }>;
}) {
  const access = await checkMemberZoneAccess("/app/me/work");
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  return (
    <Suspense fallback={<WorkLoading />}>
      <WorkList viewer={access.data.viewer} searchParams={searchParams} />
    </Suspense>
  );
}

async function WorkList({
  viewer,
  searchParams,
}: {
  viewer: AuthenticatedViewer;
  searchParams: Promise<{ kind?: string; deleted?: string }>;
}) {
  const params = await searchParams;
  const all = await loadOwnWork(viewer);
  const kind = isWorkKind(params.kind) ? params.kind : undefined;
  const items = kind ? all.filter((item) => item.kind === kind) : all;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">My Work</h1>
          <p className="text-text-muted">
            Add your projects, achievements and certificates. Published work counts straight away.
          </p>
        </div>
        <Link className="text-accent-text underline" href="/app/me/work/new">
          Add work
        </Link>
      </header>
      {params.deleted === "1" ? <Notice>Submission deleted.</Notice> : null}
      <nav aria-label="Filter work by kind" className="flex flex-wrap gap-3">
        <Link
          aria-current={!kind ? "page" : undefined}
          className="rounded-control border border-border-subtle px-3 py-2 aria-[current=page]:bg-surface-sunken"
          href="/app/me/work"
        >
          All ({all.length})
        </Link>
        {Object.entries(WORK_KINDS).map(([key, label]) => (
          <Link
            key={key}
            aria-current={kind === key ? "page" : undefined}
            className="rounded-control border border-border-subtle px-3 py-2 aria-[current=page]:bg-surface-sunken"
            href={`/app/me/work?kind=${key}`}
          >
            {label} ({all.filter((item) => item.kind === key).length})
          </Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <EmptyState
          title="No work here yet"
          description="Add a submission with links to your work and supporting evidence."
          action={
            <Link
              className="text-accent-text underline"
              href={`/app/me/work/new?kind=${kind ?? "project"}`}
            >
              Add your first {kind ? WORK_KINDS[kind].toLowerCase() : "submission"}
            </Link>
          }
        />
      ) : null}
      {groups.map((group) => {
        const rows = items.filter((item) => group.statuses.includes(item.status));
        return (
          <section key={group.label} aria-label={group.label} className="flex flex-col gap-3">
            <h2 className="text-xl font-semibold">
              {group.label} ({rows.length})
            </h2>
            {rows.length === 0 ? (
              <p className="text-sm text-text-muted">No submissions in this group.</p>
            ) : (
              <ul className="grid min-w-0 gap-3 sm:grid-cols-2">
                {rows.map((item) => (
                  <li
                    key={item.id}
                    className="min-w-0 rounded-card border border-border-subtle bg-card-bg p-4"
                  >
                    <Link
                      className="font-semibold text-accent-text underline [overflow-wrap:anywhere]"
                      href={`/app/me/work/${item.id}`}
                    >
                      {item.title}
                    </Link>
                    <p className="text-sm text-text-muted">
                      {WORK_KINDS[item.kind]} · {WORK_STATUSES[item.status]}
                    </p>
                    <p className="text-xs text-text-muted">
                      Updated{" "}
                      <time dateTime={item.updatedAt.toISOString()}>
                        {item.updatedAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
                      </time>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
