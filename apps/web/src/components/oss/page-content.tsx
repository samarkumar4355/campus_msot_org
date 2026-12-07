import Link from "next/link";
import { notFound } from "next/navigation";

import {
  auditReadDenial,
  can,
  ForbiddenError,
  NotFoundError,
  scopeFor,
} from "@campus-msot/core/authz";
import { getOssDetail, listOssLeaderboard, OSS_LEADERBOARD_LIST } from "@campus-msot/core/oss";

import { OssDetailView, OssLeaderboard, OssSummary } from "./views";

import type { AuthenticatedViewer } from "@campus-msot/core/authz";
import type { SearchParamsInput } from "@campus-msot/core/list";

import { ExportMenu } from "@/components/exports/export-menu";
import { Button, buttonClasses } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { loadOssPage } from "@/lib/oss-page";

export type OssZone = "app" | "admin" | "hq";
export async function OssPageContent({
  viewer,
  zone,
  params,
}: {
  readonly viewer: AuthenticatedViewer;
  readonly zone: OssZone;
  readonly params: SearchParamsInput;
}) {
  let data: Awaited<ReturnType<typeof loadOssPage>>;
  try {
    data = await loadOssPage(viewer, params);
  } catch (error) {
    if (error instanceof ForbiddenError)
      return (
        <PermissionDenied whoCanSee="Students in their own cohort, campus admins in their assigned campus, and Mirai HQ." />
      );
    throw error;
  }
  const { scope, query, rows, own, options, pinned } = data;
  const base = `/${zone}/open-source`;
  const filters = query.filters;
  const pageRows = rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
  const ownRow = pinned;
  const pageHref = (page: number) =>
    `${base}?${OSS_LEADERBOARD_LIST.toSearchParams({ ...query, page })}`;
  const exportParams = OSS_LEADERBOARD_LIST.toSearchParams(query).toString();
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-text-muted">
            {zone === "app" ? "Member Portal" : zone === "hq" ? "Mirai HQ" : "Campus Admin"}
          </p>
          <h1 className="text-2xl font-semibold">Open Source Tracker</h1>
          <p
            className="mt-2 inline-block rounded-control border border-border-subtle px-2 py-1 text-xs"
            data-testid="oss-scope"
          >
            Scope:{" "}
            {scope.audience === "members"
              ? "Your cohort"
              : scope.campusIds === "all"
                ? "All campuses"
                : "Assigned campus"}
          </p>
        </div>
        {zone !== "app" ? (
          <div className="flex flex-wrap gap-2">
            <ExportMenu
              csvHref={`/api/v1/exports/oss.leaderboard.csv?${exportParams}`}
              csvLabel="Export leaderboard CSV"
            />
            <ExportMenu
              csvHref={`/api/v1/exports/oss.prs.csv?${exportParams}`}
              csvLabel="Export PR CSV"
            />
            {zone === "hq" ? (
              <Link href="/hq/settings/oss" className={buttonClasses("secondary", "sm")}>
                OSS policy
              </Link>
            ) : null}
          </div>
        ) : null}
      </header>
      {zone === "app" && own ? <OssSummary data={own} own /> : null}
      <form
        action={base}
        method="get"
        className="grid gap-3 rounded-card border border-border-subtle bg-card-bg p-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        <label className="text-sm">
          Ranking metric
          <select
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
            name="metric"
            defaultValue={filters.metric ?? "merged"}
          >
            {[
              ["merged", "Merged"],
              ["total", "Total qualifying"],
              ["open", "Open"],
              ["closed", "Closed (not merged)"],
            ].map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {(
          [
            ["organisation", "Organisation", filters.organisation],
            ["repository", "Repository (owner/name)", filters.repository],
          ] as const
        ).map(([name, label, value]) => (
          <label className="text-sm" key={name}>
            {label}
            <input
              className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
              name={name}
              defaultValue={value}
              maxLength={250}
            />
          </label>
        ))}
        <label className="text-sm">
          Section
          <select
            name="sectionId"
            defaultValue={filters.sectionId ?? ""}
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
          >
            <option value="">All sections</option>
            {options.sections.map((section) => (
              <option key={section.id} value={section.id}>
                {section.batchLabel} · {section.code}
              </option>
            ))}
          </select>
        </label>
        {zone !== "app" ? (
          <label className="text-sm">
            Batch
            <select
              name="batchId"
              defaultValue={filters.batchId ?? ""}
              className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
            >
              <option value="">All batches</option>
              {options.batches.map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batch.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {zone === "hq" ? (
          <label className="text-sm">
            Campus
            <select
              name="campusId"
              defaultValue={filters.campusId ?? ""}
              className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
            >
              <option value="">All campuses</option>
              {options.campuses.map((campus) => (
                <option key={campus.id} value={campus.id}>
                  {campus.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="text-sm">
          Has merged PR
          <select
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
            name="hasMerged"
            defaultValue={filters.hasMerged ?? ""}
          >
            <option value="">Everyone</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </select>
        </label>
        <label className="text-sm">
          Contributing students
          <select
            name="contributing"
            defaultValue={filters.contributing ?? ""}
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
          >
            <option value="">Everyone</option>
            <option value="true">With qualifying PRs</option>
            <option value="false">No qualifying PRs</option>
          </select>
        </label>
        <div className="flex items-end gap-3">
          <Button type="submit">Apply filters</Button>
          <Link href={base} className="text-sm text-accent-text underline">
            Reset
          </Link>
        </div>
      </form>
      <OssLeaderboard
        rows={pageRows}
        ownRow={ownRow}
        basePath={base}
        canSeeDetails={zone !== "app"}
      />
      <nav
        className="flex flex-wrap items-center gap-4 text-sm"
        aria-label="Leaderboard pagination"
      >
        <span>
          {rows.length} students · page {query.page}
        </span>
        {query.page > 1 ? (
          <Link href={pageHref(query.page - 1)} className="text-accent-text underline">
            Previous page
          </Link>
        ) : null}
        {query.page * query.pageSize < rows.length ? (
          <Link href={pageHref(query.page + 1)} className="text-accent-text underline">
            Next page
          </Link>
        ) : null}
      </nav>
    </div>
  );
}
export async function OssHandleContent({
  viewer,
  zone,
  handle,
}: {
  readonly viewer: AuthenticatedViewer;
  readonly zone: OssZone;
  readonly handle: string;
}) {
  if (!can(viewer, "open_source:read").allowed)
    return <PermissionDenied whoCanSee="Authorized students, campus admins and HQ." />;
  const scope = await scopeFor(viewer, "open_source", "read");
  const rows = await listOssLeaderboard(scope);
  const row = rows.find((row) => row.handle.toLowerCase() === handle.toLowerCase());
  if (!row) {
    await auditReadDenial(scope, handle);
    notFound();
  }
  let data: Awaited<ReturnType<typeof getOssDetail>>;
  try {
    data = await getOssDetail(scope, row.studentId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Link href={`/${zone}/open-source`} className="text-sm text-accent-text underline">
        Back to Open Source
      </Link>
      <h1 className="text-2xl font-semibold">{row.name} · Open Source</h1>
      {zone !== "app" ? (
        <ExportMenu csvHref={`/api/v1/exports/oss.prs.csv?studentId=${row.studentId}`} />
      ) : null}
      <OssDetailView data={data} zone={zone === "app" ? undefined : zone} />
    </div>
  );
}
