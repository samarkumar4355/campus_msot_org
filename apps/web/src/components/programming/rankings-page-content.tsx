import Link from "next/link";

import {
  PROGRAMMING_PLATFORMS,
  RANKINGS_LIST,
  type ProgrammingPlatform,
  type ProgrammingSortKey,
} from "@campus-msot/core/dal";

import { LeaderboardTable } from "./leaderboard-table";

import type { RankingsPageData } from "@/lib/rankings-page";

import { ExportMenu } from "@/components/exports/export-menu";
import { buttonClasses } from "@/components/ui/button";
import { formatAbsolute, formatRelative } from "@/lib/format-time";

const labels: Readonly<Record<ProgrammingPlatform, string>> = {
  leetcode: "LeetCode",
  codeforces: "Codeforces",
  codechef: "CodeChef",
};

const sortOptions: Readonly<
  Record<ProgrammingPlatform, readonly (readonly [ProgrammingSortKey, string])[]>
> = {
  leetcode: [
    ["problemPoints", "Problem points"],
    ["contestRating", "Contest rating"],
    ["solvedTotal", "Total solved"],
    ["solvedHard", "Hard solved"],
  ],
  codeforces: [
    ["rating", "Current rating"],
    ["maxRating", "Max rating"],
    ["solvedTotal", "Solved"],
    ["contestsCount", "Contests"],
  ],
  codechef: [
    ["rating", "Current rating"],
    ["maxRating", "Highest rating"],
    ["stars", "Stars"],
    ["solvedTotal", "Solved"],
  ],
};

export function RankingsPageContent({ data }: { readonly data: RankingsPageData }) {
  const { platform, query, zone } = data;
  const base = `/${zone}/rankings/${platform}`;
  const now = new Date();
  const pageCount = Math.max(1, Math.ceil(data.filteredCount / 50));
  const href = (page: number) =>
    `${base}?${RANKINGS_LIST.toSearchParams({ ...query, page }).toString()}`;
  const exportHref = `/api/v1/exports/rankings.${platform}.csv?${RANKINGS_LIST.toSearchParams(query).toString()}`;
  const batchOptions = data.selectedCampusId
    ? data.batchOptions.filter((batch) => batch.campusId === data.selectedCampusId)
    : data.batchOptions;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-text-muted">
              {zone === "hq" ? "Mirai HQ" : "Campus Admin"} · Rankings
            </p>
            <h1 className="text-2xl font-semibold">Programming rankings</h1>
            <p className="text-sm text-text-muted">
              {data.selectedCampusName ?? "All campuses"} · {data.scopeCount} active students
            </p>
          </div>
          <ExportMenu csvHref={exportHref} csvLabel="Export filtered CSV" />
        </div>
        <nav aria-label="Ranking platforms" className="flex flex-wrap gap-2">
          {PROGRAMMING_PLATFORMS.map((entry) => (
            <Link
              key={entry}
              href={`/${zone}/rankings/${entry}`}
              aria-current={entry === platform ? "page" : undefined}
              className={buttonClasses(entry === platform ? "primary" : "secondary", "sm")}
            >
              {labels[entry]}
            </Link>
          ))}
        </nav>
        <p
          className="text-sm text-text-muted"
          title={data.latestAt ? formatAbsolute(data.latestAt) : undefined}
        >
          Last updated: {data.latestAt ? formatRelative(data.latestAt, now) : "Not available"}
        </p>
      </header>

      <form
        action={base}
        method="get"
        className="grid gap-4 rounded-card border border-border-subtle bg-card-bg p-4 sm:grid-cols-2 lg:grid-cols-4"
        data-testid="ranking-filters"
      >
        {zone === "hq" ? (
          <label className="text-sm">
            Campus
            <select
              name="campusId"
              defaultValue={data.selectedCampusId ?? ""}
              className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
            >
              <option value="">All campuses</option>
              {data.campusOptions.map((campus) => (
                <option key={campus.id} value={campus.id}>
                  {campus.label}
                </option>
              ))}
            </select>
          </label>
        ) : data.selectedCampusId ? (
          <input type="hidden" name="campusId" value={data.selectedCampusId} />
        ) : null}
        <label className="text-sm">
          Batch
          <select
            name="batchId"
            defaultValue={query.filters.batchId ?? ""}
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
          >
            <option value="">All batches</option>
            {batchOptions.map((batch) => (
              <option key={batch.id} value={batch.id}>
                {batch.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Ranking metric
          <select
            name="sort"
            defaultValue={query.sort.key}
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
          >
            {sortOptions[platform].map(([entry, label]) => (
              <option key={entry} value={entry}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Student name
          <input
            name="name"
            maxLength={100}
            defaultValue={query.filters.name ?? ""}
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
          />
        </label>
        <label className="text-sm">
          Section
          <select
            name="section"
            defaultValue={query.filters.section ?? ""}
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
          >
            <option value="">All sections</option>
            {data.sections.map((section) => (
              <option key={section.id} value={section.id}>
                {section.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Linked profiles
          <select
            name="linked"
            defaultValue={query.filters.linked ?? "all"}
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
          >
            <option value="all">Include not linked</option>
            <option value="only">Linked only</option>
          </select>
        </label>
        {platform === "leetcode" ? (
          <>
            <label className="text-sm">
              Minimum rating
              <input
                name="minRating"
                type="number"
                min={0}
                step={1}
                defaultValue={query.filters.minRating ?? ""}
                className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
              />
            </label>
            <label className="text-sm">
              Minimum solved
              <input
                name="minSolved"
                type="number"
                min={0}
                step={1}
                defaultValue={query.filters.minSolved ?? ""}
                className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
              />
            </label>
            <label className="text-sm">
              Badge
              <input
                name="badge"
                maxLength={100}
                defaultValue={query.filters.badge ?? ""}
                className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
              />
            </label>
          </>
        ) : null}
        {platform === "codeforces" ? (
          <>
            <label className="text-sm">
              Minimum rating
              <input
                name="minRating"
                type="number"
                min={0}
                step={1}
                defaultValue={query.filters.minRating ?? ""}
                className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
              />
            </label>
            <label className="text-sm">
              Rank title
              <input
                name="rankTitle"
                maxLength={100}
                defaultValue={query.filters.rankTitle ?? ""}
                className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
              />
            </label>
          </>
        ) : null}
        {platform === "codechef" ? (
          <>
            <label className="text-sm">
              Minimum rating
              <input
                name="minRating"
                type="number"
                min={0}
                step={1}
                defaultValue={query.filters.minRating ?? ""}
                className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
              />
            </label>
            <label className="text-sm">
              Stars
              <input
                name="stars"
                type="number"
                min={0}
                max={7}
                step={1}
                defaultValue={query.filters.stars ?? ""}
                className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
              />
            </label>
          </>
        ) : null}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="excludeStale"
            value="true"
            defaultChecked={query.filters.excludeStale ?? false}
          />
          Exclude stale data
        </label>
        <button type="submit" className={buttonClasses("primary", "sm")}>
          Apply filters
        </button>
      </form>

      <LeaderboardTable platform={platform} rows={data.rows} now={now} zone={zone} />

      <nav aria-label="Ranking pages" className="flex items-center justify-between gap-3">
        {query.page > 1 ? (
          <Link href={href(query.page - 1)} className={buttonClasses("secondary", "sm")}>
            Previous
          </Link>
        ) : (
          <span />
        )}
        <span className="text-sm text-text-muted">
          Page {Math.min(query.page, pageCount)} of {pageCount} · {data.filteredCount} students
        </span>
        {query.page < pageCount ? (
          <Link href={href(query.page + 1)} className={buttonClasses("secondary", "sm")}>
            Next
          </Link>
        ) : (
          <span />
        )}
      </nav>
    </div>
  );
}
