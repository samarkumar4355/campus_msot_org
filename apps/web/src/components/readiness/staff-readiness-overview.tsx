import Link from "next/link";

import {
  READINESS_LIST,
  type ReadinessListRow,
  type ReadinessListQuery,
} from "@campus-msot/core/scoring";

import { ExportMenu } from "@/components/exports/export-menu";

export interface StaffReadinessOverviewProps {
  readonly rows: readonly ReadinessListRow[];
  readonly filtered: readonly ReadinessListRow[];
  readonly query: ReadinessListQuery;
  readonly zone: "admin" | "hq";
}

const CATEGORIES = ["Ready", "Almost", "Needs Work"] as const;

export function StaffReadinessOverview({
  rows,
  filtered,
  query,
  zone,
}: StaffReadinessOverviewProps) {
  const scored = rows.filter((row) => row.category !== null);
  const counts = CATEGORIES.map((category) => ({
    category,
    count: scored.filter((row) => row.category === category).length,
  }));
  const batches = [...new Map(rows.map((row) => [row.batchId, row.batchLabel])).entries()].sort(
    (a, b) => a[1].localeCompare(b[1]),
  );
  const campuses = [...new Map(rows.map((row) => [row.campusId, row.campusName])).entries()].sort(
    (a, b) => a[1].localeCompare(b[1]),
  );
  const exportHref = `/api/v1/exports/readiness.csv?${READINESS_LIST.toSearchParams(query).toString()}`;
  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm text-text-muted">
          {zone === "hq" ? "Mirai HQ" : "Campus administration"} · Readiness
        </p>
        <h1 className="text-2xl font-semibold">Readiness overview</h1>
        <p>
          {rows.length} active students · {scored.length} scored · {rows.length - scored.length}{" "}
          awaiting a score
        </p>
      </header>
      <section aria-label="Readiness distribution" className="space-y-2">
        <h2 className="text-lg font-semibold">Distribution</h2>
        {counts.map(({ category, count }) => (
          <div key={category} className="space-y-1">
            <p>
              {category}: {count} of {scored.length} scored students
            </p>
            <div
              role="img"
              aria-label={`${category}: ${count} of ${scored.length} scored students`}
              className="h-3 rounded-full bg-neutral-bg"
            >
              <div
                className="h-3 rounded-full bg-primary-solid"
                style={{ width: scored.length ? `${(count / scored.length) * 100}%` : "0%" }}
              />
            </div>
          </div>
        ))}
      </section>
      <section aria-label="Readiness by batch" className="space-y-3">
        <h2 className="text-lg font-semibold">Batch split</h2>
        <div
          className="overflow-x-auto"
          role="region"
          aria-label="Batch readiness table"
          tabIndex={0}
        >
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead>
              <tr>
                <th scope="col" className="p-2">
                  Batch
                </th>
                {CATEGORIES.map((category) => (
                  <th key={category} scope="col" className="p-2">
                    {category}
                  </th>
                ))}
                <th scope="col" className="p-2">
                  No score
                </th>
              </tr>
            </thead>
            <tbody>
              {batches.map(([id, label]) => {
                const batchRows = rows.filter((row) => row.batchId === id);
                return (
                  <tr key={id} className="border-t border-border-subtle">
                    <th scope="row" className="p-2">
                      {label}
                    </th>
                    {CATEGORIES.map((category) => (
                      <td key={category} className="p-2">
                        {batchRows.filter((row) => row.category === category).length}
                      </td>
                    ))}
                    <td className="p-2">
                      {batchRows.filter((row) => row.category === null).length}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section className="space-y-3" aria-label="Student readiness list">
        <h2 className="text-lg font-semibold">Students needing follow-up</h2>
        <form method="get" className="flex flex-wrap items-end gap-3">
          {zone === "hq" ? (
            <label className="flex flex-col gap-1">
              Campus
              <select
                name="campusId"
                defaultValue={query.filters.campusId ?? ""}
                className="rounded border border-border-strong bg-surface p-2"
              >
                <option value="">All campuses</option>
                {campuses.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="flex flex-col gap-1">
            Batch
            <select
              name="batchId"
              defaultValue={query.filters.batchId ?? ""}
              className="rounded border border-border-strong bg-surface p-2"
            >
              <option value="">All batches</option>
              {batches.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Category
            <select
              name="category"
              defaultValue={query.filters.category ?? ""}
              className="rounded border border-border-strong bg-surface p-2"
            >
              <option value="">All categories</option>
              {CATEGORIES.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </label>
          <button className="rounded bg-primary-solid px-4 py-2 text-on-primary">Apply</button>
        </form>
        <p>{filtered.length} matching students</p>
        <ExportMenu csvHref={exportHref} csvLabel="Export filtered CSV" />
        <div className="overflow-x-auto" role="region" aria-label="Readiness students" tabIndex={0}>
          <table className="w-full min-w-[42rem] text-left text-sm">
            <thead>
              <tr>
                <th scope="col" className="p-2">
                  Student
                </th>
                {zone === "hq" ? (
                  <th scope="col" className="p-2">
                    Campus
                  </th>
                ) : null}
                <th scope="col" className="p-2">
                  Batch
                </th>
                <th scope="col" className="p-2">
                  Score
                </th>
                <th scope="col" className="p-2">
                  Category
                </th>
                <th scope="col" className="p-2">
                  Missing inputs
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 100).map((row) => (
                <tr key={row.studentId} className="border-t border-border-subtle">
                  <th scope="row" className="p-2">
                    <Link
                      href={`/${zone}/students/${row.studentId}?tab=readiness`}
                      className="text-accent-text underline"
                    >
                      {row.name}
                    </Link>
                    <span className="block text-xs text-text-muted">{row.rollNo}</span>
                  </th>
                  {zone === "hq" ? <td className="p-2">{row.campusName}</td> : null}
                  <td className="p-2">{row.batchLabel}</td>
                  <td className="p-2">{row.total?.toFixed(1) ?? "No score"}</td>
                  <td className="p-2">{row.category ?? "Not computed"}</td>
                  <td className="p-2">
                    {row.missingInputs.length
                      ? `${row.missingInputs.length}: ${row.missingInputs.join("; ")}`
                      : "None"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length > 100 ? (
          <p>Showing first 100 rows. Export CSV for the complete filtered list.</p>
        ) : null}
      </section>
    </div>
  );
}
