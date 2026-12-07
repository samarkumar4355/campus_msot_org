"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

import type {
  DirectoryFilterOptions,
  DirectoryPlatform,
  DirectoryQuery,
  DirectoryResult,
} from "@campus-msot/core/dal";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Input, Select } from "@/components/ui/fields";
import { FilterBar, FilterDrawer, type AppliedFilter } from "@/components/ui/filters";
import { Pagination } from "@/components/ui/pagination";
import { StatusChip } from "@/components/ui/status-chip";

const PLATFORM_LABELS: Readonly<Record<DirectoryPlatform, string>> = {
  github: "GitHub",
  linkedin: "LinkedIn",
  leetcode: "LeetCode",
  codeforces: "Codeforces",
  codechef: "CodeChef",
  gfg: "GFG",
  hackerrank: "HackerRank",
  portfolio: "Portfolio",
};

const PLATFORM_OPTIONS: readonly { value: DirectoryPlatform; label: string }[] = [
  { value: "github", label: "GitHub" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "leetcode", label: "LeetCode" },
  { value: "codeforces", label: "Codeforces" },
  { value: "codechef", label: "CodeChef" },
  { value: "gfg", label: "GFG" },
  { value: "hackerrank", label: "HackerRank" },
  { value: "portfolio", label: "Portfolio" },
];

interface DirectoryViewProps {
  readonly result: DirectoryResult;
  readonly options: DirectoryFilterOptions;
  readonly query: DirectoryQuery;
}

function buildSearchString(next: Partial<DirectoryQuery>): string {
  const params = new URLSearchParams();
  if (next.q) params.set("q", next.q);
  if (next.campusId) params.set("campusId", next.campusId);
  if (next.batchId) params.set("batchId", next.batchId);
  if (next.track) params.set("track", next.track);
  if (next.skills) params.set("skills", next.skills);
  if (next.platform) params.set("platform", next.platform);
  if (next.page && next.page > 1) params.set("page", String(next.page));
  return params.toString();
}

export function DirectoryView({ result, options, query }: DirectoryViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [searchDraft, setSearchDraft] = useState(query.q ?? "");
  const [skillDraft, setSkillDraft] = useState(query.skills ?? "");

  const navigateWith = (patch: Partial<DirectoryQuery>) => {
    const merged: DirectoryQuery = {
      ...query,
      ...patch,
      page: patch.page ?? 1,
    };
    const qs = buildSearchString(merged);
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };

  const clearAllFilters = () => {
    setSearchDraft("");
    setSkillDraft("");
    router.replace(pathname);
  };

  const visibleBatches = useMemo(() => {
    if (!query.campusId) return options.batches;
    return options.batches.filter((b) => b.campusId === query.campusId);
  }, [options.batches, query.campusId]);

  const appliedFilters = useMemo<AppliedFilter[]>(() => {
    const list: AppliedFilter[] = [];
    if (query.q) {
      list.push({
        key: "q",
        label: `Search: ${query.q}`,
        onRemove: () => {
          setSearchDraft("");
          navigateWith({ q: undefined });
        },
      });
    }
    if (query.campusId && options.crossCampusAllowed) {
      const campusName = options.campuses.find((c) => c.id === query.campusId)?.label ?? "Campus";
      list.push({
        key: "campusId",
        label: `Campus: ${campusName}`,
        onRemove: () => navigateWith({ campusId: undefined, batchId: undefined }),
      });
    }
    if (query.batchId) {
      const batchName = options.batches.find((b) => b.id === query.batchId)?.label ?? "Batch";
      list.push({
        key: "batchId",
        label: `Batch: ${batchName}`,
        onRemove: () => navigateWith({ batchId: undefined }),
      });
    }
    if (query.track) {
      list.push({
        key: "track",
        label: `Track: ${query.track}`,
        onRemove: () => navigateWith({ track: undefined }),
      });
    }
    if (query.skills) {
      list.push({
        key: "skills",
        label: `Skill: ${query.skills}`,
        onRemove: () => {
          setSkillDraft("");
          navigateWith({ skills: undefined });
        },
      });
    }
    if (query.platform) {
      list.push({
        key: "platform",
        label: `Platform: ${PLATFORM_LABELS[query.platform]}`,
        onRemove: () => navigateWith({ platform: undefined }),
      });
    }
    return list;
  }, [options, query]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = searchDraft.trim();
    navigateWith({ q: trimmed || undefined });
  };

  const renderFilterControls = (prefix: string) => (
    <>
      {options.crossCampusAllowed ? (
        <Select
          id={`${prefix}campus`}
          label="Campus"
          placeholder="All campuses"
          value={query.campusId ?? ""}
          onChange={(e) =>
            navigateWith({
              campusId: e.target.value || undefined,
              batchId: undefined,
            })
          }
          options={options.campuses.map((c) => ({ value: c.id, label: c.label }))}
        />
      ) : null}
      <Select
        id={`${prefix}batch`}
        label="Batch"
        placeholder="All batches"
        value={query.batchId ?? ""}
        onChange={(e) => navigateWith({ batchId: e.target.value || undefined })}
        options={visibleBatches.map((b) => ({ value: b.id, label: b.label }))}
      />
      <Select
        id={`${prefix}track`}
        label="Track"
        placeholder="All tracks"
        value={query.track ?? ""}
        onChange={(e) => navigateWith({ track: e.target.value || undefined })}
        options={options.tracks.map((t) => ({ value: t, label: t }))}
      />
      <Select
        id={`${prefix}platform`}
        label="Linked platform"
        placeholder="Any platform"
        value={query.platform ?? ""}
        onChange={(e) =>
          navigateWith({
            platform: (e.target.value || undefined) as DirectoryPlatform | undefined,
          })
        }
        options={PLATFORM_OPTIONS}
      />
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-2">
        <Input
          id={`${prefix}skills`}
          label="Skill"
          placeholder="e.g. TypeScript, SQL"
          list="directory-skills-list"
          value={skillDraft}
          onChange={(e) => setSkillDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              navigateWith({ skills: skillDraft.trim() || undefined });
            }
          }}
          className="min-w-0 flex-1"
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => navigateWith({ skills: skillDraft.trim() || undefined })}
        >
          Apply skill
        </Button>
      </div>
    </>
  );

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <datalist id="directory-skills-list">
        {options.skills.map((skill) => (
          <option key={skill} value={skill} />
        ))}
      </datalist>

      <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-end gap-2">
        <Input
          id="directory-search"
          name="q"
          label="Search students"
          placeholder="Search by name or skill"
          value={searchDraft}
          onChange={(e) => setSearchDraft(e.target.value)}
          className="min-w-0 flex-1 sm:max-w-md"
        />
        <Button type="submit" variant="secondary" size="sm">
          Search
        </Button>
      </form>

      <FilterBar applied={appliedFilters} onClearAll={clearAllFilters}>
        {renderFilterControls("bar-")}
      </FilterBar>
      <FilterDrawer applied={appliedFilters} onClearAll={clearAllFilters}>
        {renderFilterControls("drawer-")}
      </FilterDrawer>

      {result.rows.length === 0 ? (
        <EmptyState
          title={
            appliedFilters.length > 0
              ? "No students match these filters"
              : "No active students in the directory"
          }
          description={
            appliedFilters.length > 0
              ? "Try broadening your search or clearing one or more filters."
              : "Active students will appear here once enrolled."
          }
          action={
            appliedFilters.length > 0 ? (
              <Button variant="secondary" size="sm" onClick={clearAllFilters}>
                Clear all
              </Button>
            ) : null
          }
        />
      ) : (
        <div
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
          data-testid="directory-grid"
        >
          {result.rows.map((card, index) => {
            const topSkills = card.skills.slice(0, 5);
            const extraSkills = Math.max(0, card.skills.length - topSkills.length);
            const metaLine = [card.campusLabel, card.batchLabel].filter(Boolean).join(" · ");

            return (
              <article
                key={card.id ?? card.profileSlug ?? index}
                data-testid="directory-card"
                className="flex min-w-0 flex-col justify-between gap-3 rounded-card border border-border-subtle bg-card-bg p-4"
              >
                <div className="flex min-w-0 flex-col gap-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">
                      {card.profileSlug ? (
                        <Link
                          href={`/app/students/${card.profileSlug}`}
                          scroll={false}
                          className="text-accent-text hover:underline"
                        >
                          {card.fullName ?? "Student"}
                        </Link>
                      ) : (
                        <span>{card.fullName ?? "Student"}</span>
                      )}
                    </h2>
                    {card.track ? (
                      <StatusChip tone="info" size="sm">
                        {card.track}
                      </StatusChip>
                    ) : null}
                  </div>
                  {metaLine ? (
                    <p className="text-sm text-text-muted [overflow-wrap:anywhere]">{metaLine}</p>
                  ) : null}
                  {topSkills.length > 0 ? (
                    <ul className="flex flex-wrap gap-1.5" aria-label="Top skills">
                      {topSkills.map((skill) => (
                        <li
                          key={skill}
                          className="rounded-control border border-border-subtle bg-surface-sunken px-2 py-0.5 text-xs"
                        >
                          {skill}
                        </li>
                      ))}
                      {extraSkills > 0 ? (
                        <li className="px-1 py-0.5 text-xs text-text-muted">+{extraSkills} more</li>
                      ) : null}
                    </ul>
                  ) : null}
                </div>

                {card.platforms.length > 0 ? (
                  <ul
                    className="flex flex-wrap gap-1.5 border-t border-border-subtle pt-2.5"
                    aria-label="Linked platforms"
                  >
                    {card.platforms.map((platform) => (
                      <li
                        key={platform}
                        className="rounded-full border border-border-subtle px-2 py-0.5 text-xs text-text-muted"
                      >
                        {PLATFORM_LABELS[platform]}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      <Pagination
        page={result.page}
        pageSize={result.pageSize}
        total={result.total}
        onPageChange={(nextPage) => navigateWith({ page: nextPage })}
      />
    </div>
  );
}
