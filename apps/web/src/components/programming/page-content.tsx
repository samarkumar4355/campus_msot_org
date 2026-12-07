import Link from "next/link";

import {
  PROGRAMMING_LIST,
  PROGRAMMING_PLATFORMS,
  type ProgrammingLeaderboard,
  type ProgrammingPlatform,
  type ProgrammingSortKey,
} from "@campus-msot/core/dal";

import { LeaderboardTable } from "./leaderboard-table";

import { buttonClasses } from "@/components/ui/button";
import { DataStateBadge } from "@/components/ui/data-state-badge";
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

function ScopeBadge({ data }: { readonly data: ProgrammingLeaderboard }) {
  const own = data.ownRow;
  const text =
    data.scopeKind === "cohort"
      ? `Your cohort: ${own.campusName} · ${own.batchLabel} (${data.scopeCount} students)`
      : data.scopeKind === "campus"
        ? `Your campus: ${own.campusName} (${data.scopeCount} students)`
        : `All campuses (${data.scopeCount} students)`;
  return (
    <p
      className="inline-flex rounded-full border border-border-subtle bg-surface-sunken px-3 py-1 text-sm"
      data-testid="programming-scope"
    >
      {text}
    </p>
  );
}

export function ProgrammingPageContent({ data }: { readonly data: ProgrammingLeaderboard }) {
  const { platform, query, ownRow } = data;
  const base = `/app/programming/${platform}`;
  const now = new Date();
  const pageCount = Math.max(1, Math.ceil(data.filteredCount / 50));
  const href = (page: number) =>
    `${base}?${PROGRAMMING_LIST.toSearchParams({ ...query, page }).toString()}`;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="space-y-4">
        <div>
          <p className="text-sm text-text-muted">Member Portal</p>
          <h1 className="text-2xl font-semibold">Programming</h1>
        </div>
        <nav aria-label="Programming platforms" className="flex flex-wrap gap-2">
          {PROGRAMMING_PLATFORMS.map((entry) => (
            <Link
              key={entry}
              href={`/app/programming/${entry}`}
              aria-current={entry === platform ? "page" : undefined}
              className={buttonClasses(entry === platform ? "primary" : "secondary", "sm")}
            >
              {labels[entry]}
            </Link>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-3">
          <ScopeBadge data={data} />
          <DataStateBadge
            state={ownRow.state}
            at={ownRow.lastSuccessAt ?? ownRow.asOf}
            reason={ownRow.failureReason ?? undefined}
            now={now}
          />
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-text-muted">
          <p>
            {ownRow.rank === null
              ? `You: Unranked of ${data.scopeCount}`
              : `You: #${ownRow.rank} of ${data.scopeCount}`}
          </p>
          <p title={data.latestAt ? formatAbsolute(data.latestAt) : undefined}>
            Last updated: {data.latestAt ? formatRelative(data.latestAt, now) : "Not available"}
          </p>
        </div>
      </header>

      <form
        action={base}
        method="get"
        className="grid gap-4 rounded-card border border-border-subtle bg-card-bg p-4 sm:grid-cols-2 lg:grid-cols-4"
        data-testid="programming-filters"
      >
        <label className="text-sm">
          Ranking metric
          <select
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
            name="sort"
            defaultValue={query.sort.key}
          >
            {sortOptions[platform].map(([entry, label]) => (
              <option key={entry} value={entry}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Campus
          <select
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
            name="view"
            defaultValue={query.filters.view ?? "all"}
          >
            <option value="all">All campuses</option>
            <option value="campus">My campus ({ownRow.campusName})</option>
          </select>
        </label>
        <label className="text-sm">
          Student name
          <input
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
            name="name"
            maxLength={100}
            defaultValue={query.filters.name ?? ""}
          />
        </label>
        <label className="text-sm">
          Section
          <select
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
            name="section"
            defaultValue={query.filters.section ?? ""}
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
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
            name="linked"
            defaultValue={query.filters.linked ?? "all"}
          >
            <option value="all">Include not linked</option>
            <option value="only">Linked only</option>
          </select>
        </label>
        {platform !== "leetcode" ? null : (
          <>
            <label className="text-sm">
              Minimum solved
              <input
                className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
                name="minSolved"
                type="number"
                min={0}
                step={1}
                defaultValue={query.filters.minSolved ?? ""}
              />
            </label>
            <label className="text-sm">
              Badge
              <input
                className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
                name="badge"
                maxLength={100}
                defaultValue={query.filters.badge ?? ""}
              />
            </label>
          </>
        )}
        {platform === "codeforces" ? (
          <label className="text-sm">
            Rank title
            <input
              className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
              name="rankTitle"
              maxLength={100}
              defaultValue={query.filters.rankTitle ?? ""}
            />
          </label>
        ) : null}
        {platform === "codechef" ? (
          <label className="text-sm">
            Stars
            <input
              className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
              name="stars"
              type="number"
              min={0}
              max={7}
              step={1}
              defaultValue={query.filters.stars ?? ""}
            />
          </label>
        ) : null}
        <label className="text-sm">
          Minimum rating
          <input
            className="mt-1 block w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
            name="minRating"
            type="number"
            min={0}
            step={1}
            defaultValue={query.filters.minRating ?? ""}
          />
        </label>
        <label className="flex min-h-10 items-center gap-2 self-end text-sm">
          <input
            type="checkbox"
            name="excludeStale"
            value="true"
            defaultChecked={query.filters.excludeStale === true}
          />
          Exclude stale
        </label>
        <div className="flex items-end gap-2">
          <button className={buttonClasses("primary", "md")} type="submit">
            Apply filters
          </button>
          <Link className={buttonClasses("secondary", "md")} href={base}>
            Clear
          </Link>
        </div>
      </form>

      <LeaderboardTable platform={platform} ownRow={ownRow} rows={data.rows} now={now} />

      <nav aria-label="Leaderboard pagination" className="flex items-center justify-between gap-4">
        <span className="text-sm text-text-muted">
          Page {Math.min(query.page, pageCount)} of {pageCount}
        </span>
        <div className="flex gap-2">
          {query.page > 1 ? (
            <Link className={buttonClasses("secondary", "sm")} href={href(query.page - 1)}>
              Previous
            </Link>
          ) : null}
          {query.page < pageCount ? (
            <Link className={buttonClasses("secondary", "sm")} href={href(query.page + 1)}>
              Next
            </Link>
          ) : null}
        </div>
      </nav>
    </div>
  );
}
