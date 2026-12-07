import Link from "next/link";

import { FollowupRows } from "./operational-views";
import { OverviewCharts } from "./overview-charts";

import type { CampusOverview, OverviewCoding, FollowupRow } from "@campus-msot/core/dal";
import type { ReactNode } from "react";

import { StatTile } from "@/components/ui/feedback";
import { formatAbsolute } from "@/lib/format-time";

interface CampusOverviewProps {
  readonly data: CampusOverview;
  readonly campusName: string;
  readonly zone: "admin" | "hq";
  readonly followupRows?: readonly FollowupRow[];
}

interface OverviewTileProps {
  readonly id: string;
  readonly label: string;
  readonly value: number | string | null;
  readonly href: string;
  readonly description?: ReactNode;
  readonly unit?: string;
  readonly linkLabel?: string;
}

function OverviewTile({ id, label, value, href, description, unit, linkLabel }: OverviewTileProps) {
  return (
    <div data-overview-tile={id}>
      <StatTile
        label={label}
        value={value}
        description={description}
        unit={unit}
        footer={
          <Link href={href} className="text-sm text-accent-text underline">
            {linkLabel ?? `View ${label.toLowerCase()}`}
          </Link>
        }
      />
    </div>
  );
}

const PLATFORM_LABELS: Readonly<Record<OverviewCoding["platforms"][number]["platform"], string>> = {
  github: "GitHub",
  leetcode: "LeetCode",
  codeforces: "Codeforces",
  codechef: "CodeChef",
  gfg: "GeeksforGeeks",
  hackerrank: "HackerRank",
};

const panelClass = "space-y-3";
const tilesClass = "grid gap-3 sm:grid-cols-2 xl:grid-cols-4";

export function CampusOverviewView({ data, campusName, zone, followupRows }: CampusOverviewProps) {
  const base = `/${zone}`;
  const href = (path: string, filters: Readonly<Record<string, string>> = {}): string => {
    const params = new URLSearchParams(filters);
    if (zone === "hq") params.set("campusId", data.campusId);
    return `${base}/${path}${params.size ? `?${params}` : ""}`;
  };
  const allStudents = href("students", { status: "active" });
  const totalStudents = new URLSearchParams(zone === "hq" ? { campusId: data.campusId } : {});
  for (const status of ["active", "invited", "inactive", "graduated", "transferred"])
    totalStudents.append("status", status);
  const { students, profiles, readiness, coding, oss, verification, schedule, followup, activity } =
    data;
  const leaderboardHref = (
    platform: OverviewCoding["platforms"][number]["platform"],
    batchId?: string,
  ): string =>
    ["leetcode", "codeforces", "codechef"].includes(platform)
      ? href(`rankings/${platform}`, { linked: "only", ...(batchId ? { batchId } : {}) })
      : platform === "github"
        ? href("open-source", { ...(batchId ? { batchId } : {}) })
        : href("students", { status: "active", platform, ...(batchId ? { batch: batchId } : {}) });
  return (
    <div className="flex min-w-0 flex-col gap-8" data-campus-overview={data.campusId}>
      <header className="space-y-1">
        <p className="text-sm text-text-muted">
          {zone === "hq" ? "Mirai HQ · Read-only campus view" : "Campus Admin Console"}
        </p>
        <h1 className="text-2xl font-semibold">{campusName}</h1>
        <p className="text-text-muted">Campus overview</p>
      </header>
      <section aria-labelledby="students-heading" className={panelClass}>
        <h2 id="students-heading" className="text-lg font-semibold">
          Students
        </h2>
        <div className={tilesClass}>
          <OverviewTile
            id="students-total"
            label="Total students"
            value={students.total}
            href={`${base}/students?${totalStudents}`}
          />
          <OverviewTile
            id="students-active"
            label="Active students"
            value={students.active}
            href={allStudents}
          />
          <OverviewTile
            id="students-inactive"
            label="Inactive students"
            value={students.inactive}
            href={href("students", { status: "inactive" })}
          />
          <OverviewTile
            id="students-invited"
            label="Not yet activated"
            value={students.invited}
            href={href("students", { status: "invited" })}
          />
        </div>
      </section>
      <section aria-labelledby="profiles-heading" className={panelClass}>
        <h2 id="profiles-heading" className="text-lg font-semibold">
          Profile completion
        </h2>
        <p className="text-sm text-text-muted">
          {profiles.complete} of {profiles.total} active and invited students have all required
          fields.
        </p>
        <div className={tilesClass}>
          <OverviewTile
            id="profiles-complete"
            label="Complete profiles"
            value={profiles.percent}
            unit="%"
            href={href("students", { completion: "complete" })}
          />
          {(
            [
              ["github", "Missing GitHub", profiles.missingGithub],
              ["linkedin", "Missing LinkedIn", profiles.missingLinkedin],
              ["resume", "Missing resume", profiles.missingResume],
              ["leetcode", "Missing LeetCode", profiles.missingLeetcode],
            ] as const
          ).map(([field, label, value]) => (
            <OverviewTile
              key={field}
              id={`profiles-${field}`}
              label={label}
              value={value}
              href={href("students", { completion: `missing_${field}` })}
            />
          ))}
        </div>
      </section>
      <section aria-labelledby="readiness-heading" className={panelClass}>
        <h2 id="readiness-heading" className="text-lg font-semibold">
          Readiness
        </h2>
        <p className="text-sm text-text-muted">
          Active enrolled students · {readiness.unscored} awaiting a score. Average uses computed
          scores only.
        </p>
        <div className={tilesClass}>
          <OverviewTile
            id="readiness-average"
            label="Average readiness"
            value={readiness.average}
            unit="/ 100"
            href={href("readiness")}
          />
          {(
            [
              ["ready", "Ready", readiness.ready],
              ["almost", "Almost", readiness.almost],
              ["needs-work", "Needs Work", readiness.needsWork],
            ] as const
          ).map(([id, category, value]) => (
            <OverviewTile
              key={id}
              id={`readiness-${id}`}
              label={category}
              value={value}
              href={href("readiness", { category })}
            />
          ))}
        </div>
      </section>
      <OverviewCharts readiness={readiness} coding={coding} />
      <section aria-label="Readiness by batch" className="space-y-3">
        <h2 className="text-lg font-semibold">Readiness by batch</h2>
        <div
          role="region"
          aria-label="Batch readiness figures"
          tabIndex={0}
          className="overflow-x-auto rounded-card border border-border-subtle"
        >
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {["Batch", "Ready", "Almost", "Needs Work", "No score"].map((label) => (
                  <th key={label} scope="col" className="p-3">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {readiness.batches.map((batch) => (
                <tr key={batch.batchId} className="border-t border-border-subtle">
                  <th scope="row" className="p-3">
                    <Link
                      className="text-accent-text underline"
                      href={href("readiness", { batchId: batch.batchId })}
                    >
                      {batch.label}
                    </Link>
                  </th>
                  {[batch.ready, batch.almost, batch.needsWork, batch.unscored].map(
                    (value, index) => (
                      <td key={index} className="p-3 tabular-nums">
                        {value}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!readiness.batches.length ? <p>No active enrolled students yet.</p> : null}
      </section>
      <section aria-labelledby="coding-heading" className={panelClass}>
        <h2 id="coding-heading" className="text-lg font-semibold">
          Coding participation
        </h2>
        <p className="text-sm text-text-muted">
          Linked accounts among {coding.total} active students. Top five per platform and batch use
          current measured scores.
        </p>
        <div className={tilesClass}>
          {coding.platforms.map((platform) => (
            <OverviewTile
              key={platform.platform}
              id={`coding-${platform.platform}`}
              label={`${PLATFORM_LABELS[platform.platform]} linked`}
              value={platform.percent}
              unit="%"
              description={`${platform.linked} of ${coding.total} active students`}
              href={href("students", { status: "active", platform: platform.platform })}
            />
          ))}
        </div>
        {coding.leaders.length ? (
          <div
            role="region"
            aria-label="Top five coding students per batch"
            tabIndex={0}
            className="overflow-x-auto rounded-card border border-border-subtle"
          >
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  {["Platform / batch", "Rank", "Student", "Score"].map((label) => (
                    <th key={label} scope="col" className="p-3">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {coding.leaders.map((row) => (
                  <tr
                    key={`${row.platform}-${row.studentId}`}
                    className="border-t border-border-subtle"
                  >
                    <td className="p-3">
                      <Link
                        className="text-accent-text underline"
                        href={leaderboardHref(row.platform, row.batchId)}
                      >
                        {PLATFORM_LABELS[row.platform]} · {row.batchLabel}
                      </Link>
                    </td>
                    <td className="p-3 tabular-nums">{row.rank}</td>
                    <th scope="row" className="p-3">
                      <Link
                        className="text-accent-text underline"
                        href={href(`students/${row.studentId}`, {
                          tab: row.platform === "github" ? "open-source" : "coding",
                        })}
                      >
                        {row.name ?? "Name hidden"}
                      </Link>
                    </th>
                    <td className="p-3 tabular-nums">
                      {row.score}{" "}
                      {row.platform === "leetcode"
                        ? "problem points"
                        : row.platform === "github"
                          ? "merged PRs"
                          : row.platform === "gfg" || row.platform === "hackerrank"
                            ? "solved"
                            : "rating"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>
            No measured coding scores yet. Linked accounts appear after their first successful sync
            or verification.
          </p>
        )}
      </section>
      <section aria-labelledby="oss-heading" className={panelClass}>
        <h2 id="oss-heading" className="text-lg font-semibold">
          Open source
        </h2>
        <p className="text-sm text-text-muted">
          Qualifying PRs from {oss.synced} synced students with an active GitHub account and
          enrolment.
        </p>
        <div className={tilesClass}>
          {(
            [
              ["open", "Open PRs", oss.open],
              ["merged", "Merged PRs", oss.merged],
              ["closed", "Closed-unmerged PRs", oss.closed],
            ] as const
          ).map(([state, label, value]) => (
            <OverviewTile
              key={state}
              id={`oss-${state}`}
              label={label}
              value={value}
              href={href("open-source", { metric: state })}
            />
          ))}
          <OverviewTile
            id="oss-contributors"
            label="Contributing students"
            value={oss.contributors}
            href={href("open-source", { contributing: "true" })}
          />
          <OverviewTile
            id="oss-disqualifications"
            label="PR disqualifications pending"
            linkLabel="Review open source"
            value={oss.pendingDisqualifications}
            description="Disqualifications take effect immediately; there is no pending queue."
            href={href("open-source")}
          />
        </div>
      </section>
      <section aria-labelledby="verification-heading" className={panelClass}>
        <h2 id="verification-heading" className="text-lg font-semibold">
          Verification
        </h2>
        <div className={tilesClass}>
          <OverviewTile
            id="verification-pending"
            label="Pending verification"
            value={verification.pending}
            description="Work, corrections and manual platform statistics"
            href={href("verification", { status: "pending" })}
          />
          <OverviewTile
            id="verification-oldest"
            label="Oldest pending age"
            value={verification.oldestDays}
            unit="days"
            href={href("verification", { status: "pending" })}
          />
          <OverviewTile
            id="verification-overdue"
            label="Older than 7 days"
            value={verification.olderThanSeven}
            href={href("verification", { status: "pending", olderThan: "7" })}
          />
        </div>
      </section>
      <section aria-labelledby="schedule-heading" className={panelClass}>
        <h2 id="schedule-heading" className="text-lg font-semibold">
          Opportunities and events
        </h2>
        <div className={tilesClass}>
          <OverviewTile
            id="schedule-deadlines"
            label="Deadlines in 7 days"
            value={schedule.deadlines}
            href={href("opportunities", {
              status: "published",
              deadlineWithinDays: "7",
              sort: "deadline",
              dir: "asc",
            })}
          />
          <OverviewTile
            id="schedule-events"
            label="Upcoming events"
            value={schedule.events}
            href={href("events", { upcoming: "true" })}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {(
            [
              ["Next deadlines", schedule.opportunities, "opportunities"],
              ["Next campus events", schedule.upcomingEvents, "events"],
            ] as const
          ).map(([label, items, path]) => (
            <div key={path} className="space-y-2 rounded-card border border-border-subtle p-4">
              <h3 className="font-medium">{label}</h3>
              {items.length ? (
                <ul className="space-y-2">
                  {items.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={href(`${path}/${item.id}`)}
                        className="text-accent-text underline"
                      >
                        {item.title}
                      </Link>
                      <p className="text-sm text-text-muted">{formatAbsolute(new Date(item.at))}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No upcoming items.</p>
              )}
            </div>
          ))}
        </div>
      </section>
      <section aria-labelledby="followup-heading" className={panelClass}>
        <h2 id="followup-heading" className="text-lg font-semibold">
          Follow-up
        </h2>
        <OverviewTile
          id="followup-count"
          label="Students needing follow-up"
          value={followup.count}
          href={zone === "admin" ? href("followup") : href("students", { needsFollowup: "true" })}
          description="Incomplete profiles, missing handles or assessments, 30-day inactivity, and stale or failed syncs. Academic flags apply only where your title and privacy settings permit: active backlogs or attendance below 75%."
        />
        {followupRows ? <FollowupRows rows={followupRows} zone={zone} /> : null}
      </section>
      <section id="recent-activity" aria-labelledby="activity-heading" className={panelClass}>
        <h2 id="activity-heading" className="text-lg font-semibold">
          Activity
        </h2>
        <OverviewTile
          id="activity-count"
          label="Campus actions in 30 days"
          value={activity.count}
          href={href(zone === "admin" ? "activity" : "audit", { recentDays: "30" })}
          description="Recent submissions, admin actions and verifications from the campus audit log."
        />
        <p className="text-sm text-text-muted">
          Latest {activity.recent.length} actions. This summary contains no before/after values.
        </p>
        {activity.recent.length ? (
          <ul className="divide-y divide-border-subtle rounded-card border border-border-subtle">
            {activity.recent.map((item) => (
              <li key={item.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
                <span className="break-words">
                  {item.action} · {item.entityType}
                </span>
                <time dateTime={item.at} className="text-text-muted">
                  {formatAbsolute(new Date(item.at))}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p>No campus activity in the last 30 days.</p>
        )}
      </section>
    </div>
  );
}
