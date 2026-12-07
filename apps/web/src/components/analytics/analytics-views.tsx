import Link from "next/link";

import { ANALYTICS_PLATFORMS, type AnalyticsFilters } from "@campus-msot/core/list";

import type {
  AnalyticsOptions,
  CampusComparisonRow,
  CampusSnapshotTrend,
} from "@campus-msot/core/dal";

interface FilterProps {
  readonly action: string;
  readonly filters: AnalyticsFilters;
  readonly options: AnalyticsOptions;
}
const control = "block w-full min-w-0 rounded border border-border-strong bg-card-bg p-2";
export function AnalyticsFiltersForm({ action, filters, options }: FilterProps) {
  const choices = [
    { name: "campusId", label: "Campus", rows: options.campuses },
    { name: "sessionId", label: "Session", rows: options.sessions },
    {
      name: "year",
      label: "Year",
      rows: [1, 2, 3, 4, 5, 6].map((year) => ({ id: String(year), label: `Year ${year}` })),
    },
    {
      name: "batchId",
      label: "Batch",
      rows: options.batches.filter((row) => !filters.campusId || row.campusId === filters.campusId),
    },
    {
      name: "sectionId",
      label: "Section",
      rows: options.sections.filter((row) => !filters.batchId || row.batchId === filters.batchId),
    },
    {
      name: "category",
      label: "Readiness category",
      rows: ["Ready", "Almost", "Needs Work"].map((label) => ({ id: label, label })),
    },
    {
      name: "platform",
      label: "Platform",
      rows: ANALYTICS_PLATFORMS.map((label) => ({ id: label, label })),
    },
  ] as const;
  return (
    <form
      key={JSON.stringify(filters)}
      action={action}
      className="grid min-w-0 gap-3 rounded-card border border-border-subtle bg-card-bg p-4 sm:grid-cols-2 xl:grid-cols-4"
      aria-label="Analytics filters"
    >
      {choices.map((choice) => (
        <div key={choice.name} className="min-w-0 text-sm">
          <label htmlFor={`analytics-${choice.name}`}>{choice.label}</label>
          <select
            id={`analytics-${choice.name}`}
            name={choice.name}
            defaultValue={filters[choice.name] ?? ""}
            className={control}
          >
            <option value="">All</option>
            {choice.rows.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </div>
      ))}
      {(["from", "to"] as const).map((name) => (
        <label key={name} className="text-sm">
          {name === "from" ? "From (IST)" : "To (IST)"}
          <input type="date" name={name} defaultValue={filters[name]} className={control} />
        </label>
      ))}
      <div className="flex items-end gap-3">
        <button type="submit" className="rounded bg-primary-solid px-4 py-2 text-on-primary">
          Apply filters
        </button>
        <Link href={`${action}?campusId=`} className="underline">
          Clear
        </Link>
      </div>
    </form>
  );
}

export interface ChartDatum {
  readonly label: string;
  readonly value: number | null;
}
interface ChartProps {
  readonly title: string;
  readonly rows: readonly ChartDatum[];
}
export function AnalyticsChart({ title, rows }: ChartProps) {
  const min = Math.min(0, ...rows.map((row) => row.value ?? 0));
  const max = Math.max(0, ...rows.map((row) => row.value ?? 0));
  const range = Math.max(1, max - min);
  return (
    <figure className="min-w-0 space-y-3 rounded-card border border-border-subtle bg-card-bg p-4">
      <figcaption className="font-semibold">{title}</figcaption>
      {!rows.length ? (
        <p>No observations for these filters.</p>
      ) : (
        <>
          <div className="max-h-80 overflow-y-auto" aria-hidden="true">
            {rows.map((row, i) => (
              <div
                key={`${row.label}-${i}`}
                className="mb-2 grid grid-cols-[minmax(0,10rem)_1fr_4rem] items-center gap-2 text-sm"
              >
                <span className="break-words">{row.label}</span>
                <svg viewBox="0 0 100 12" preserveAspectRatio="none" className="h-3 w-full">
                  <rect
                    x={(100 * (Math.min(0, row.value ?? 0) - min)) / range}
                    width={(100 * Math.abs(row.value ?? 0)) / range}
                    height="12"
                    fill="currentColor"
                    className="text-accent-text"
                  />
                </svg>
                <span>{displayMetric(row.value)}</span>
              </div>
            ))}
          </div>
          <details>
            <summary className="cursor-pointer underline">{title} — figures</summary>
            <div className="max-h-80 overflow-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">{title}</caption>
                <thead>
                  <tr>
                    <th scope="col">Group</th>
                    <th scope="col">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={`${row.label}-${i}`}>
                      <th scope="row" className="font-normal">
                        {row.label}
                      </th>
                      <td>{displayMetric(row.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </figure>
  );
}

export function displayMetric(value: number | null): string {
  return value === null ? "Not available" : String(value);
}

const columns: readonly { readonly key: keyof CampusComparisonRow; readonly label: string }[] = [
  { key: "students", label: "Students" },
  { key: "activationPct", label: "Activated %" },
  { key: "profilePct", label: "Profile complete %" },
  { key: "readiness", label: "Readiness average" },
  { key: "ready", label: "Ready" },
  { key: "almost", label: "Almost" },
  { key: "needsWork", label: "Needs Work" },
  { key: "unscored", label: "Unscored" },
  { key: "leetcodeMedian", label: "Median LeetCode points" },
  { key: "codeforcesMedian", label: "Median Codeforces rating" },
  { key: "prsOpen", label: "Open PRs" },
  { key: "prsMerged", label: "Merged PRs" },
  { key: "prsClosed", label: "Closed unmerged PRs" },
  { key: "contributorsPct", label: "Contributing %" },
  { key: "verifiedProjects", label: "Verified projects" },
  { key: "hackathonPoints", label: "Hackathon points" },
  { key: "liveOpportunities", label: "Live opportunities" },
  { key: "verificationBacklog", label: "Verification backlog" },
  { key: "sgpa", label: "Average SGPA" },
];

interface ComparisonProps {
  readonly rows: readonly CampusComparisonRow[];
  readonly trends: readonly CampusSnapshotTrend[];
  readonly filters: AnalyticsFilters;
}
export function HqComparisonView({ rows, trends, filters }: ComparisonProps) {
  return (
    <div className="min-w-0 space-y-6" data-hq-comparison>
      <p className="text-sm text-text-muted">
        Current roster: active and invited students; inactive, graduated and transferred students
        are excluded. Date filters apply to metric observations, PR creation, work submissions,
        listing creation and snapshot capture in IST. Activation, profile and academic percentages
        describe the current roster. Unknown values are shown explicitly.
      </p>
      <section aria-labelledby="comparison-title" className="min-w-0 space-y-2">
        <h2 id="comparison-title" className="text-lg font-semibold">
          Campus comparison
        </h2>
        <div
          className="max-w-full overflow-x-auto rounded border border-border-subtle"
          tabIndex={0}
          role="region"
          aria-label="Campus comparison table"
        >
          <table className="w-max min-w-full text-left text-sm">
            <caption className="sr-only">Aggregate comparison of selected campuses</caption>
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 z-10 bg-card-bg p-3">
                  Campus
                </th>
                {columns.map((col) => (
                  <th scope="col" key={col.key} className="max-w-32 p-3">
                    {col.label}
                  </th>
                ))}
                {ANALYTICS_PLATFORMS.map((platform) => (
                  <th scope="col" key={platform} className="p-3">
                    {platform} linked %
                  </th>
                ))}
                <th scope="col" className="p-3">
                  Drill down
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.campusId}
                  data-comparison-campus={row.campusId}
                  className="border-t border-border-subtle"
                >
                  <th scope="row" className="sticky left-0 z-10 max-w-52 bg-card-bg p-3">
                    {row.campus}
                  </th>
                  {columns.map((col) => (
                    <td key={col.key} className="p-3" data-metric={col.key}>
                      {displayMetric(
                        typeof row[col.key] === "number" ? (row[col.key] as number) : null,
                      )}
                    </td>
                  ))}
                  {ANALYTICS_PLATFORMS.map((platform) => (
                    <td key={platform} className="p-3">
                      {displayMetric(
                        row.platforms.find((p) => p.platform === platform)?.percent ?? null,
                      )}
                    </td>
                  ))}
                  <td className="space-x-3 whitespace-nowrap p-3">
                    <Link
                      className="underline"
                      href={`/hq/students?${new URLSearchParams({ campusId: row.campusId, ...(filters.batchId ? { batch: filters.batchId } : {}), ...(filters.platform ? { platform: filters.platform } : {}) })}`}
                    >
                      Students
                    </Link>
                    <Link
                      className="underline"
                      href={`/hq/readiness?${new URLSearchParams({ campusId: row.campusId, ...(filters.batchId ? { batchId: filters.batchId } : {}), ...(filters.category ? { category: filters.category } : {}) })}`}
                    >
                      Readiness
                    </Link>
                    <Link
                      className="underline"
                      href={`/hq/academics?${new URLSearchParams({ campusId: row.campusId, source: "comparison", ...(filters.batchId ? { batchId: filters.batchId } : {}), ...(filters.sessionId ? { sessionId: filters.sessionId } : {}) })}`}
                    >
                      Academic records (audited)
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p>No campuses match these filters.</p>}
      </section>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <AnalyticsChart
          title="Readiness distribution by campus"
          rows={rows.flatMap((row) => [
            { label: `${row.campus} · Ready`, value: row.ready },
            { label: `${row.campus} · Almost`, value: row.almost },
            { label: `${row.campus} · Needs Work`, value: row.needsWork },
            { label: `${row.campus} · Unscored`, value: row.unscored },
          ])}
        />
        <AnalyticsChart
          title="Platform adoption (%)"
          rows={rows.flatMap((row) =>
            row.platforms.map((p) => ({
              label: `${row.campus} · ${p.platform}`,
              value: p.percent,
            })),
          )}
        />
        <AnalyticsChart
          title="Quarterly snapshot trend"
          rows={trends.map((row) => ({
            label: `${row.snapshot} · ${row.campus}`,
            value: row.average,
          }))}
        />
      </div>
      <p className="text-sm text-text-muted">
        Snapshot trends retain the campus, cohort and scoring version captured at the time; hidden
        or incomplete snapshots are excluded. Different scoring versions can affect comparisons.
      </p>
      {trends.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption>Snapshot versions and cohort sizes</caption>
            <thead>
              <tr>
                <th scope="col">Quarter</th>
                <th scope="col">Campus</th>
                <th scope="col">Students</th>
                <th scope="col">Scoring version</th>
              </tr>
            </thead>
            <tbody>
              {trends.map((row) => (
                <tr key={`${row.snapshotId}-${row.campusId}`}>
                  <td>{row.snapshot}</td>
                  <td>{row.campus}</td>
                  <td>{row.count}</td>
                  <td>{row.configVersionId}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
