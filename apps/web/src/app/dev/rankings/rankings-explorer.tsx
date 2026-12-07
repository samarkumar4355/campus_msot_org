"use client";

import { useMemo, useState } from "react";

import {
  SAMPLE_CAMPUSES,
  type SampleCampusKey,
  type SampleStudentRecord,
} from "../_components/sample-students";

import { StudentProfileView } from "@/components/directory/student-profile-view";

type RankingScope = "mirai" | SampleCampusKey;

type RankingCriterion =
  "overall" | "open_source" | "merged_prs" | "dsa_solved" | "codeforces" | "leetcode" | "codechef";

const CRITERIA: readonly {
  readonly key: RankingCriterion;
  readonly label: string;
  readonly shortLabel: string;
}[] = [
  { key: "overall", label: "Overall Performance", shortLabel: "Mirai Score" },
  { key: "open_source", label: "Most Open Source", shortLabel: "OSS PRs & Contribs" },
  { key: "merged_prs", label: "Most Merged PRs", shortLabel: "Merged PRs" },
  { key: "dsa_solved", label: "Most DSA Solved", shortLabel: "Total DSA Solved" },
  { key: "codeforces", label: "Highest Codeforces", shortLabel: "Codeforces Rating" },
  { key: "leetcode", label: "Highest LeetCode", shortLabel: "LeetCode Rating" },
  { key: "codechef", label: "Highest CodeChef", shortLabel: "CodeChef Rating" },
];

function getMetrics(student: SampleStudentRecord) {
  const cf = student.profile.coding.find((c) => c.platform === "codeforces");
  const lc = student.profile.coding.find((c) => c.platform === "leetcode");
  const cc = student.profile.coding.find((c) => c.platform === "codechef");
  const oss = student.profile.openSource;

  const cfRating = cf?.rating ?? 0;
  const lcRating = lc?.rating ?? 0;
  const ccRating = cc?.rating ?? 0;
  const dsaSolved = (cf?.solvedTotal ?? 0) + (lc?.solvedTotal ?? 0) + (cc?.solvedTotal ?? 0);
  const totalPrs = oss.metrics?.totalQualifying ?? 0;
  const mergedPrs = oss.metrics?.merged ?? 0;
  const contributions365d = oss.activity?.contributions365d ?? 0;
  const openSourceScore = totalPrs * 20 + contributions365d;
  const mergeRate = totalPrs > 0 ? Math.round((mergedPrs / totalPrs) * 100) : 0;

  // Composite overall score normalized for cross-campus Mirai ranking
  const overallScore = Math.round(
    cfRating * 0.35 +
      lcRating * 0.25 +
      ccRating * 0.15 +
      dsaSolved * 0.5 +
      mergedPrs * 12 +
      contributions365d * 0.15,
  );

  return {
    cfRating,
    lcRating,
    ccRating,
    dsaSolved,
    totalPrs,
    mergedPrs,
    mergeRate,
    contributions365d,
    openSourceScore,
    overallScore,
  };
}

function scoreForCriterion(
  m: ReturnType<typeof getMetrics>,
  criterion: RankingCriterion,
): { readonly value: number; readonly display: string } {
  switch (criterion) {
    case "overall":
      return { value: m.overallScore, display: `${m.overallScore} pts` };
    case "open_source":
      return {
        value: m.openSourceScore,
        display: `${m.totalPrs} PRs · ${m.contributions365d} contribs`,
      };
    case "merged_prs":
      return { value: m.mergedPrs, display: `${m.mergedPrs} merged (${m.mergeRate}%)` };
    case "dsa_solved":
      return { value: m.dsaSolved, display: `${m.dsaSolved} solved` };
    case "codeforces":
      return { value: m.cfRating, display: `${m.cfRating} rating` };
    case "leetcode":
      return { value: m.lcRating, display: `${m.lcRating} rating` };
    case "codechef":
      return { value: m.ccRating, display: `${m.ccRating} rating` };
  }
}

function rankNameClass(rank: number): string {
  if (rank === 1) return "rank-one-name text-lg tracking-tight";
  if (rank === 2) return "rank-two-name text-lg tracking-tight";
  if (rank === 3) return "rank-three-name text-lg tracking-tight";
  if (rank === 4) return "rank-four-name text-lg tracking-tight";
  if (rank === 5) return "rank-five-name text-lg tracking-tight";
  return "text-base font-semibold text-foreground";
}

function rankBadgeClass(rank: number): string {
  if (rank === 1)
    return "border-amber-400/80 bg-gradient-to-br from-amber-500/20 to-red-500/20 text-amber-400";
  if (rank === 2) return "border-pink-400/80 bg-pink-500/15 text-pink-400";
  if (rank === 3) return "border-blue-500/80 bg-blue-500/15 text-blue-400";
  if (rank === 4) return "border-sky-400/80 bg-sky-400/15 text-sky-400";
  if (rank === 5) return "border-green-400/80 bg-green-500/15 text-green-400";
  return "border-border-subtle bg-surface text-text-muted";
}

export function RankingsExplorer({
  students,
  initialScope = "mirai",
}: {
  readonly students: readonly SampleStudentRecord[];
  readonly initialScope?: RankingScope;
}) {
  const [scope, setScope] = useState<RankingScope>(initialScope);
  const [criterion, setCriterion] = useState<RankingCriterion>("overall");
  const [query, setQuery] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  const miraiRankBySlug = useMemo(() => {
    const sortedAll = [...students]
      .map((s) => ({
        slug: s.slug,
        score: scoreForCriterion(getMetrics(s), criterion).value,
      }))
      .sort((a, b) => b.score - a.score);
    return new Map(sortedAll.map((item, idx) => [item.slug, idx + 1]));
  }, [students, criterion]);

  const ranked = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return students
      .filter((s) => (scope === "mirai" ? true : s.campusKey === scope))
      .filter((s) => {
        if (!normalizedQuery) return true;
        const haystack = [
          s.profile.fullName ?? "",
          s.campusName,
          s.profile.track ?? "",
          ...s.profile.about.skills,
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(normalizedQuery);
      })
      .map((student) => {
        const metrics = getMetrics(student);
        const primary = scoreForCriterion(metrics, criterion);
        return { student, metrics, primary };
      })
      .sort((a, b) => b.primary.value - a.primary.value);
  }, [students, scope, criterion, query]);

  const selectedStudent = useMemo(
    () => (selectedSlug ? (students.find((s) => s.slug === selectedSlug) ?? null) : null),
    [selectedSlug, students],
  );

  if (selectedStudent) {
    const miraiRank = miraiRankBySlug.get(selectedStudent.slug) ?? null;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface-raised p-4">
          <button
            type="button"
            onClick={() => setSelectedSlug(null)}
            className="rounded-full border border-border-subtle bg-surface px-4 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-accent-text"
          >
            ← Back to{" "}
            {scope === "mirai"
              ? "Mirai Rank (All Campuses)"
              : (SAMPLE_CAMPUSES.find((c) => c.key === scope)?.name ?? "Rankings")}
          </button>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {miraiRank !== null ? (
              <span className="animated-multi-border rounded-full px-3 py-1 font-semibold text-foreground">
                Mirai Rank #{miraiRank}
              </span>
            ) : null}
            <span className="animated-multi-border rounded-full px-3 py-1 font-medium text-foreground">
              Campus: {selectedStudent.campusName}
            </span>
          </div>
        </div>
        <StudentProfileView profile={selectedStudent.profile} />
      </div>
    );
  }

  const activeCriterionMeta = CRITERIA.find((c) => c.key === criterion) ?? CRITERIA[0];

  return (
    <div className="space-y-6">
      {/* Top College / Mirai Rank Selector */}
      <section
        aria-label="Select college or Mirai overall ranking"
        className="rounded-2xl border border-border-subtle bg-card-bg p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Select Ranking Scope / College</h2>
            <p className="text-xs text-text-muted">
              Choose <strong>Mirai Rank</strong> to compare all students across every campus, or
              pick a college to view its campus ranking.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setScope("mirai")}
              className={
                scope === "mirai"
                  ? "animated-multi-border-active rounded-full px-4 py-1.5 text-sm font-semibold text-foreground"
                  : "animated-multi-border rounded-full px-4 py-1.5 text-sm font-medium text-foreground transition-transform hover:scale-[1.02]"
              }
            >
              Mirai Rank (All Campuses)
            </button>
            {SAMPLE_CAMPUSES.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setScope(c.key)}
                className={
                  scope === c.key
                    ? "animated-multi-border-active rounded-full px-4 py-1.5 text-sm font-semibold text-foreground"
                    : "animated-multi-border rounded-full px-4 py-1.5 text-sm font-medium text-foreground transition-transform hover:scale-[1.02]"
                }
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Performance Sort Filters & Search */}
      <section
        aria-label="Ranking performance filters"
        className="space-y-3 rounded-2xl border border-border-subtle bg-card-bg p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">Sort ranking by performance</h3>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search student, track, or skill..."
            aria-label="Search students in ranking"
            className="w-full rounded-full border border-border-subtle bg-surface px-4 py-1.5 text-sm sm:w-72"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {CRITERIA.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setCriterion(item.key)}
              className={
                criterion === item.key
                  ? "rounded-full border border-accent-text bg-accent-text/15 px-3 py-1 text-xs font-semibold text-accent-text"
                  : "rounded-full border border-border-subtle bg-surface px-3 py-1 text-xs text-text-muted hover:border-accent-text hover:text-foreground"
              }
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {/* Ranking List */}
      <section aria-label="Student ranking list" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold">
            {scope === "mirai"
              ? "Mirai Rank — All Campuses"
              : `${SAMPLE_CAMPUSES.find((c) => c.key === scope)?.name ?? scope} — Campus Ranking`}
          </h3>
          <p className="text-xs text-text-muted">
            Sorted by <strong>{activeCriterionMeta?.label}</strong> · Click any student card to view
            full profile, graphs, heatmaps, certificates &amp; achievements
          </p>
        </div>

        {ranked.length === 0 ? (
          <p className="rounded-card border border-border-subtle bg-card-bg p-6 text-sm text-text-muted">
            No students match your search filter.
          </p>
        ) : (
          <ol className="space-y-3">
            {ranked.map(({ student, metrics, primary }, idx) => {
              const rank = idx + 1;
              const miraiRank = miraiRankBySlug.get(student.slug) ?? rank;
              return (
                <li key={student.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedSlug(student.slug)}
                    className="w-full rounded-2xl border border-border-subtle bg-card-bg p-5 text-left transition-colors hover:border-accent-text focus:ring-2 focus:ring-accent-text focus:outline-none"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <span
                          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-sm font-bold tabular-nums ${rankBadgeClass(rank)}`}
                        >
                          #{rank}
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={rankNameClass(rank)}>{student.profile.fullName}</span>
                            <span className="animated-multi-border rounded-full px-2.5 py-0.5 text-xs font-medium text-foreground">
                              {student.campusName}
                            </span>
                            {scope !== "mirai" ? (
                              <span className="animated-multi-border rounded-full px-2.5 py-0.5 text-xs font-semibold text-foreground">
                                Mirai #{miraiRank}
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-xs text-text-muted">
                            {student.profile.batchLabel} · Year {student.profile.yearOfStudy} ·{" "}
                            {student.profile.track}
                          </p>
                        </div>
                      </div>

                      <div className="animated-multi-border rounded-full px-4 py-1.5 text-right">
                        <p className="text-[10px] tracking-wide text-text-muted uppercase">
                          {activeCriterionMeta?.shortLabel}
                        </p>
                        <p className="text-sm font-bold text-foreground tabular-nums">
                          {primary.display}
                        </p>
                      </div>
                    </div>

                    <dl className="mt-4 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-5">
                      <div className="rounded-xl border border-border-subtle bg-surface px-3 py-2">
                        <dt className="text-[11px] text-text-muted">Codeforces</dt>
                        <dd className="mt-0.5 text-sm font-semibold tabular-nums">
                          {metrics.cfRating}
                        </dd>
                      </div>
                      <div className="rounded-xl border border-border-subtle bg-surface px-3 py-2">
                        <dt className="text-[11px] text-text-muted">LeetCode</dt>
                        <dd className="mt-0.5 text-sm font-semibold tabular-nums">
                          {metrics.lcRating}
                        </dd>
                      </div>
                      <div className="rounded-xl border border-border-subtle bg-surface px-3 py-2">
                        <dt className="text-[11px] text-text-muted">CodeChef</dt>
                        <dd className="mt-0.5 text-sm font-semibold tabular-nums">
                          {metrics.ccRating}
                        </dd>
                      </div>
                      <div className="rounded-xl border border-border-subtle bg-surface px-3 py-2">
                        <dt className="text-[11px] text-text-muted">DSA Solved</dt>
                        <dd className="mt-0.5 text-sm font-semibold tabular-nums">
                          {metrics.dsaSolved}
                        </dd>
                      </div>
                      <div className="rounded-xl border border-border-subtle bg-surface px-3 py-2">
                        <dt className="text-[11px] text-text-muted">Open Source PRs</dt>
                        <dd className="mt-0.5 text-sm font-semibold tabular-nums">
                          {metrics.mergedPrs}/{metrics.totalPrs} merged
                        </dd>
                      </div>
                    </dl>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
