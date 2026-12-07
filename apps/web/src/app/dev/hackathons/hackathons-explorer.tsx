"use client";

import { useMemo, useState } from "react";

import type { HackathonPlatformSource, LiveFeedStatus } from "../_components/hackathon-feeds";
import type {
  HackathonListing,
  HackathonMode,
  HackathonOrganiserType,
} from "../_components/sample-hackathons";

import { SafeExternalLink } from "@/components/ui/safe-external-link";

const ORGANISER_FILTERS: readonly {
  readonly key: "all" | HackathonOrganiserType;
  readonly label: string;
}[] = [
  { key: "all", label: "All Hackathons" },
  { key: "government", label: "Government" },
  { key: "private_company", label: "Private Companies" },
  { key: "major_org", label: "Major Tech / Orgs" },
];

const MODE_FILTERS: readonly {
  readonly key: "all" | HackathonMode;
  readonly label: string;
}[] = [
  { key: "all", label: "All Modes" },
  { key: "online", label: "Online" },
  { key: "hybrid", label: "Hybrid" },
  { key: "onsite", label: "Onsite" },
];

const ORGANISER_BADGE_LABELS: Readonly<Record<HackathonOrganiserType, string>> = {
  government: "Government",
  private_company: "Private Company",
  major_org: "Major Tech / Org",
};

function organiserBadgeClass(type: HackathonOrganiserType): string {
  if (type === "government") return "border-amber-400/60 bg-amber-500/15 text-amber-400";
  if (type === "private_company") return "border-pink-400/60 bg-pink-500/15 text-pink-400";
  return "border-sky-400/60 bg-sky-500/15 text-sky-400";
}

function formatDeadline(
  iso: string,
  nowMs: number,
): {
  readonly formatted: string;
  readonly daysLeft: number;
  readonly isExpired: boolean;
} {
  const dt = new Date(iso);
  const diffMs = dt.getTime() - nowMs;
  const daysLeft = Math.ceil(diffMs / 86_400_000);
  const formatted = dt.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return { formatted, daysLeft, isExpired: diffMs <= 0 };
}

export function HackathonsExplorer({
  initialItems,
  platforms = [],
  feedStatuses = [],
}: {
  readonly initialItems: readonly HackathonListing[];
  readonly platforms?: readonly HackathonPlatformSource[];
  readonly feedStatuses?: readonly LiveFeedStatus[];
}) {
  const [items, setItems] = useState<readonly HackathonListing[]>(initialItems);
  const [viewMode, setViewMode] = useState<"student" | "curator">("student");
  const [organiserFilter, setOrganiserFilter] = useState<"all" | HackathonOrganiserType>("all");
  const [modeFilter, setModeFilter] = useState<"all" | HackathonMode>("all");
  const [platformFilter, setPlatformFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [nowMs] = useState(() => Date.now());

  // Add form state
  const [newTitle, setNewTitle] = useState("");
  const [newOrganiser, setNewOrganiser] = useState("");
  const [newOrgType, setNewOrgType] = useState<HackathonOrganiserType>("private_company");
  const [newEditionYear, setNewEditionYear] = useState("2027");
  const [newMode, setNewMode] = useState<HackathonMode>("online");
  const [newDeadlineDays, setNewDeadlineDays] = useState("21");
  const [newPrize, setNewPrize] = useState("");
  const [newEligibility, setNewEligibility] = useState("All Indian college students");
  const [newApplyUrl, setNewApplyUrl] = useState("https://unstop.com/");
  const [newSummary, setNewSummary] = useState("");

  const activeCount = useMemo(
    () =>
      items.filter(
        (item) => item.publishStatus === "published" && new Date(item.deadlineAt).getTime() > nowMs,
      ).length,
    [items, nowMs],
  );

  const expiredCount = useMemo(
    () => items.filter((item) => new Date(item.deadlineAt).getTime() <= nowMs).length,
    [items, nowMs],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((item) => {
        const isExpired = new Date(item.deadlineAt).getTime() <= nowMs;
        // Student view strictly hides expired, draft, and archived listings
        if (viewMode === "student") {
          if (item.publishStatus !== "published" || isExpired) return false;
        }
        if (organiserFilter !== "all" && item.organiserType !== organiserFilter) return false;
        if (modeFilter !== "all" && item.mode !== modeFilter) return false;
        if (platformFilter !== "all") {
          const src = (item.sourcePlatform ?? "").toLowerCase();
          if (src !== platformFilter.toLowerCase()) return false;
        }
        if (q) {
          const hay = [
            item.title,
            item.organiser,
            item.sourcePlatform ?? "",
            item.summary,
            item.prizePool,
            item.eligibility,
            ...item.tags,
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(a.deadlineAt).getTime() - new Date(b.deadlineAt).getTime());
  }, [items, viewMode, organiserFilter, modeFilter, platformFilter, query, nowMs]);

  function handleReopenNextEdition(id: string) {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextYear = Math.max(item.editionYear + 1, new Date(nowMs).getUTCFullYear() + 1);
        return {
          ...item,
          editionYear: nextYear,
          deadlineAt: new Date(nowMs + 30 * 86_400_000).toISOString(),
          verifiedAt: new Date(nowMs).toISOString(),
          publishStatus: "published",
          summary: `${item.organiser} ${nextYear} edition is now open for registrations.`,
        };
      }),
    );
  }

  function handleExpireNow(id: string) {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, deadlineAt: new Date(nowMs - 86_400_000).toISOString() } : item,
      ),
    );
  }

  function handleToggleArchive(id: string) {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              publishStatus: item.publishStatus === "archived" ? "published" : "archived",
            }
          : item,
      ),
    );
  }

  function handleAddHackathon(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    const title = newTitle.trim();
    const organiser = newOrganiser.trim();
    const editionYear = Number(newEditionYear);
    const days = Number(newDeadlineDays);

    if (!title || !organiser) {
      setFormError("Please enter both Hackathon Title and Organiser.");
      return;
    }
    if (!Number.isInteger(editionYear) || editionYear < 2024 || editionYear > 2035) {
      setFormError("Please enter a valid edition year (2024–2035).");
      return;
    }

    // Duplicate prevention: same title + organiser + editionYear
    const duplicate = items.some(
      (i) =>
        i.title.trim().toLowerCase() === title.toLowerCase() &&
        i.organiser.trim().toLowerCase() === organiser.toLowerCase() &&
        i.editionYear === editionYear &&
        i.publishStatus !== "archived",
    );
    if (duplicate) {
      setFormError(
        `A listing for "${title}" (${organiser}, ${editionYear}) already exists. Update its edition year or re-open the existing entry.`,
      );
      return;
    }

    const created: HackathonListing = {
      id: `hack-custom-${Date.now()}`,
      title,
      organiser,
      organiserType: newOrgType,
      editionYear,
      mode: newMode,
      location: newMode === "online" ? "Online (India)" : "India",
      deadlineAt: new Date(nowMs + Math.max(1, days || 14) * 86_400_000).toISOString(),
      eventDates: `${editionYear}`,
      prizePool: newPrize.trim() || "Prizes & certificates",
      eligibility: newEligibility.trim() || "Indian college students",
      teamSize: "1–4 members",
      applyUrl: newApplyUrl.trim() || "https://unstop.com/",
      sourceUrl: newApplyUrl.trim() || "https://unstop.com/",
      summary:
        newSummary.trim() || `${organiser} hackathon open to Indian students for ${editionYear}.`,
      tags: [ORGANISER_BADGE_LABELS[newOrgType], String(editionYear)],
      verifiedAt: new Date(nowMs).toISOString(),
      publishStatus: "published",
    };

    setItems((prev) => [created, ...prev]);
    setNewTitle("");
    setNewOrganiser("");
    setNewPrize("");
    setNewSummary("");
    setShowAddForm(false);
  }

  return (
    <div className="space-y-6">
      {/* Top Mode & Stats Bar */}
      <section className="rounded-2xl border border-border-subtle bg-card-bg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2.5">
            <div className="rounded-xl border border-border-subtle bg-surface px-4 py-2">
              <p className="text-[11px] text-text-muted">Open for Students</p>
              <p className="text-lg font-bold text-emerald-400 tabular-nums">{activeCount}</p>
            </div>
            <div className="rounded-xl border border-border-subtle bg-surface px-4 py-2">
              <p className="text-[11px] text-text-muted">Auto-Hidden (Past Deadline)</p>
              <p className="text-lg font-bold text-text-muted tabular-nums">{expiredCount}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="View mode"
              className="inline-flex rounded-full border border-border-subtle bg-surface p-1 text-xs"
            >
              <button
                type="button"
                onClick={() => setViewMode("student")}
                className={
                  viewMode === "student"
                    ? "rounded-full bg-accent-text px-3.5 py-1.5 font-semibold text-surface"
                    : "rounded-full px-3.5 py-1.5 text-text-muted hover:text-foreground"
                }
              >
                Student View (Active Only)
              </button>
              <button
                type="button"
                onClick={() => setViewMode("curator")}
                className={
                  viewMode === "curator"
                    ? "rounded-full bg-accent-text px-3.5 py-1.5 font-semibold text-surface"
                    : "rounded-full px-3.5 py-1.5 text-text-muted hover:text-foreground"
                }
              >
                Curator / History View ({items.length})
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="animated-multi-border rounded-full px-4 py-1.5 text-xs font-semibold text-foreground"
            >
              {showAddForm ? "Close Form" : "+ Add Hackathon"}
            </button>
          </div>
        </div>
      </section>

      {/* Add Hackathon Form */}
      {showAddForm ? (
        <form
          onSubmit={handleAddHackathon}
          className="space-y-4 rounded-2xl border border-border-subtle bg-card-bg p-5"
        >
          <h2 className="text-base font-semibold">Add Indian Hackathon Listing</h2>
          {formError ? (
            <p className="rounded-xl border border-red-500/50 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {formError}
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="text-text-muted">Hackathon Title *</span>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Adobe India Hackathon"
                className="w-full rounded-xl border border-border-subtle bg-surface px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-text-muted">Organiser *</span>
              <input
                type="text"
                required
                value={newOrganiser}
                onChange={(e) => setNewOrganiser(e.target.value)}
                placeholder="e.g. Adobe / Ministry of Education / Google"
                className="w-full rounded-xl border border-border-subtle bg-surface px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-text-muted">Organiser Type</span>
              <select
                value={newOrgType}
                onChange={(e) => setNewOrgType(e.target.value as HackathonOrganiserType)}
                className="w-full rounded-xl border border-border-subtle bg-surface px-3 py-2 text-sm"
              >
                <option value="government">Government</option>
                <option value="private_company">Private Company</option>
                <option value="major_org">Major Tech / Org</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-text-muted">Edition Year</span>
              <input
                type="number"
                value={newEditionYear}
                onChange={(e) => setNewEditionYear(e.target.value)}
                className="w-full rounded-xl border border-border-subtle bg-surface px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-text-muted">Mode</span>
              <select
                value={newMode}
                onChange={(e) => setNewMode(e.target.value as HackathonMode)}
                className="w-full rounded-xl border border-border-subtle bg-surface px-3 py-2 text-sm"
              >
                <option value="online">Online</option>
                <option value="hybrid">Hybrid</option>
                <option value="onsite">Onsite</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-text-muted">Deadline (days from today)</span>
              <input
                type="number"
                min={1}
                max={365}
                value={newDeadlineDays}
                onChange={(e) => setNewDeadlineDays(e.target.value)}
                className="w-full rounded-xl border border-border-subtle bg-surface px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-text-muted">Prize Pool</span>
              <input
                type="text"
                value={newPrize}
                onChange={(e) => setNewPrize(e.target.value)}
                placeholder="e.g. ₹2,00,000 + PPI"
                className="w-full rounded-xl border border-border-subtle bg-surface px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-text-muted">Eligibility</span>
              <input
                type="text"
                value={newEligibility}
                onChange={(e) => setNewEligibility(e.target.value)}
                className="w-full rounded-xl border border-border-subtle bg-surface px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-text-muted">Official Registration URL</span>
              <input
                type="url"
                value={newApplyUrl}
                onChange={(e) => setNewApplyUrl(e.target.value)}
                className="w-full rounded-xl border border-border-subtle bg-surface px-3 py-2 text-sm"
              />
            </label>
          </div>
          <label className="block space-y-1 text-xs">
            <span className="text-text-muted">Short Description</span>
            <input
              type="text"
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
              placeholder="Brief overview of tracks, format, or rewards"
              className="w-full rounded-xl border border-border-subtle bg-surface px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            className="rounded-full bg-accent-text px-5 py-2 text-sm font-semibold text-surface"
          >
            Publish Hackathon
          </button>
        </form>
      ) : null}

      {/* Filters & Search */}
      <section
        aria-label="Filter Indian hackathons"
        className="space-y-3 rounded-2xl border border-border-subtle bg-card-bg p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {ORGANISER_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setOrganiserFilter(f.key)}
                className={
                  organiserFilter === f.key
                    ? "animated-multi-border-active rounded-full px-4 py-1.5 text-xs font-semibold text-foreground"
                    : "rounded-full border border-border-subtle bg-surface px-4 py-1.5 text-xs font-medium text-text-muted hover:border-accent-text hover:text-foreground"
                }
              >
                {f.label}
              </button>
            ))}
          </div>

          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Adobe, Google, SIH, Meta, AI..."
            aria-label="Search hackathons"
            className="w-full rounded-full border border-border-subtle bg-surface px-4 py-1.5 text-sm sm:w-72"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-text-muted">Mode:</span>
          {MODE_FILTERS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setModeFilter(m.key)}
              className={
                modeFilter === m.key
                  ? "rounded-full border border-accent-text bg-accent-text/15 px-3 py-1 text-xs font-semibold text-accent-text"
                  : "rounded-full border border-border-subtle bg-surface px-3 py-1 text-xs text-text-muted hover:text-foreground"
              }
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-border-subtle pt-3">
          <span className="mr-1 text-xs text-text-muted">Platform:</span>
          {[
            "all",
            "Brabble",
            "Unstop",
            "Devfolio",
            "Devpost",
            "HackerEarth",
            "Hack2Skill",
            "Commudle",
            "KonfHub",
            "ETHGlobal",
            "DoraHacks",
            "Hack Club",
            "lablab.ai",
            "Kaggle",
            "CTFtime",
          ].map((plat) => (
            <button
              key={plat}
              type="button"
              onClick={() => setPlatformFilter(plat)}
              className={
                platformFilter === plat
                  ? "rounded-full border border-accent-text bg-accent-text/15 px-2.5 py-0.5 text-xs font-semibold text-accent-text"
                  : "rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 text-xs text-text-muted hover:text-foreground"
              }
            >
              {plat === "all" ? "All Platforms" : plat}
            </button>
          ))}
        </div>
      </section>

      {/* Hackathon Cards */}
      <section aria-label="Available hackathons list" className="space-y-4">
        {filtered.length === 0 ? (
          <p className="rounded-2xl border border-border-subtle bg-card-bg p-6 text-sm text-text-muted">
            No active hackathons match your current filters.
          </p>
        ) : (
          filtered.map((item) => {
            const deadline = formatDeadline(item.deadlineAt, nowMs);
            return (
              <article
                key={item.id}
                className={`rounded-2xl border p-5 sm:p-6 ${
                  deadline.isExpired || item.publishStatus === "archived"
                    ? "border-border-subtle/60 bg-card-bg/60 opacity-85"
                    : "border-border-subtle bg-card-bg"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${organiserBadgeClass(item.organiserType)}`}
                      >
                        {ORGANISER_BADGE_LABELS[item.organiserType]}
                      </span>
                      {item.sourcePlatform ? (
                        <span className="rounded-full border border-violet-400/60 bg-violet-500/15 px-2.5 py-0.5 text-xs font-semibold text-violet-300">
                          {item.sourcePlatform}
                        </span>
                      ) : null}
                      {item.isLiveFeed ? (
                        <span className="rounded-full border border-emerald-400/60 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                          Live Feed
                        </span>
                      ) : null}
                      <span className="rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 text-xs font-medium text-text-muted">
                        Edition {item.editionYear}
                      </span>
                      <span className="rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 text-xs capitalize text-text-muted">
                        {item.mode}
                      </span>
                      {deadline.isExpired ? (
                        <span className="rounded-full border border-red-500/50 bg-red-500/15 px-2.5 py-0.5 text-xs font-semibold text-red-400">
                          Deadline Passed (Hidden from Students)
                        </span>
                      ) : deadline.daysLeft <= 10 ? (
                        <span className="rounded-full border border-amber-400/60 bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-400">
                          Closing in {deadline.daysLeft}d
                        </span>
                      ) : (
                        <span className="rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-400">
                          Open · {deadline.daysLeft}d left
                        </span>
                      )}
                    </div>

                    <h3 className="text-lg font-semibold text-foreground">{item.title}</h3>
                    <p className="text-sm font-medium text-text-muted">{item.organiser}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!deadline.isExpired && item.publishStatus === "published" ? (
                      <span className="animated-multi-border rounded-full px-4 py-1.5 text-sm font-semibold text-foreground">
                        <SafeExternalLink href={item.applyUrl}>Register Now</SafeExternalLink>
                      </span>
                    ) : null}
                  </div>
                </div>

                <p className="mt-3 text-sm text-text-muted">{item.summary}</p>

                <dl className="mt-4 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
                  <div className="rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5">
                    <dt className="text-[11px] text-text-muted">Registration Deadline</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums">{deadline.formatted}</dd>
                  </div>
                  <div className="rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5">
                    <dt className="text-[11px] text-text-muted">Prize Pool / Rewards</dt>
                    <dd className="mt-0.5 font-semibold">{item.prizePool}</dd>
                  </div>
                  <div className="rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5">
                    <dt className="text-[11px] text-text-muted">Eligibility</dt>
                    <dd className="mt-0.5 font-semibold">{item.eligibility}</dd>
                  </div>
                  <div className="rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5">
                    <dt className="text-[11px] text-text-muted">Team Size &amp; Location</dt>
                    <dd className="mt-0.5 font-semibold">
                      {item.teamSize} · {item.location}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 text-text-muted"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <SafeExternalLink href={item.sourceUrl}>Official Source</SafeExternalLink>
                    {viewMode === "curator" ? (
                      <>
                        {deadline.isExpired ? (
                          <button
                            type="button"
                            onClick={() => handleReopenNextEdition(item.id)}
                            className="rounded-full border border-emerald-500/60 bg-emerald-500/15 px-3 py-1 font-semibold text-emerald-400 hover:bg-emerald-500/25"
                          >
                            Re-open Next Edition ({item.editionYear + 1})
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleExpireNow(item.id)}
                            className="rounded-full border border-amber-500/60 bg-amber-500/15 px-3 py-1 font-medium text-amber-400"
                          >
                            Simulate Deadline Passed
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleArchive(item.id)}
                          className="rounded-full border border-border-subtle bg-surface px-3 py-1 text-text-muted hover:text-foreground"
                        >
                          {item.publishStatus === "archived" ? "Unarchive" : "Archive"}
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Supported Hackathon Platforms & Live Feeds Directory */}
      {platforms.length > 0 ? (
        <section
          aria-label="Supported hackathon platforms and live feeds"
          className="space-y-4 rounded-2xl border border-border-subtle bg-card-bg p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">
                Connected Hackathon Platforms &amp; Live Feeds ({platforms.length})
              </h2>
              <p className="text-xs text-text-muted">
                Direct official hackathon hubs plus live JSON/RSS feeds (Brabble &amp; CTFtime
                fetched server-side with 15-minute caching).
              </p>
            </div>
            {feedStatuses.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {feedStatuses.map((fs) => (
                  <span
                    key={fs.source}
                    className={
                      fs.status === "ok"
                        ? "rounded-full border border-emerald-500/50 bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-400"
                        : "rounded-full border border-border-subtle bg-surface px-3 py-1 text-xs text-text-muted"
                    }
                  >
                    {fs.source}: {fs.status === "ok" ? `${fs.count} live` : "fallback"}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {platforms.map((platform) => (
              <div
                key={platform.id}
                className="flex flex-col justify-between gap-2 rounded-xl border border-border-subtle bg-surface p-3.5"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-foreground">{platform.name}</h3>
                    <span className="rounded-full border border-border-subtle bg-surface-raised px-2 py-0.5 text-[10px] font-medium text-text-muted">
                      {platform.feedType === "live_api"
                        ? "Live API"
                        : platform.feedType === "rss_feed"
                          ? "RSS Feed"
                          : platform.category}
                    </span>
                  </div>
                  <p className="text-xs text-text-muted">{platform.description}</p>
                </div>
                <div className="pt-1 text-xs font-medium">
                  <SafeExternalLink href={platform.url}>Open {platform.name}</SafeExternalLink>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
