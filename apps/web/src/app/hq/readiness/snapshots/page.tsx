import { scopeFor } from "@campus-msot/core/authz";
import {
  compareSnapshots,
  getSnapshotRows,
  listSnapshots,
  SNAPSHOT_LIST,
  type SnapshotMovement,
} from "@campus-msot/core/scoring";

import { ExportMenu } from "@/components/exports/export-menu";
import { SnapshotControls } from "@/components/readiness/snapshot-controls";
import { PermissionDenied } from "@/components/ui/feedback";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata = {
  title: "Quarterly snapshots · Mirai HQ",
  robots: { index: false, follow: false },
};

interface PageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function first(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : value?.[0];
}

const CATEGORIES = ["Ready", "Almost", "Needs Work"] as const;

function MovementMatrix({
  movements,
  label,
}: {
  readonly movements: readonly SnapshotMovement[];
  readonly label: string;
}) {
  return (
    <div className="overflow-x-auto" role="region" aria-label={label} tabIndex={0}>
      <table className="min-w-[30rem] text-left text-sm">
        <thead>
          <tr>
            <th scope="col" className="p-2">
              From / to
            </th>
            {CATEGORIES.map((category) => (
              <th key={category} scope="col" className="p-2">
                {category}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {CATEGORIES.map((from) => (
            <tr key={from} className="border-t border-border-subtle">
              <th scope="row" className="p-2 font-medium">
                {from}
              </th>
              {CATEGORIES.map((to) => (
                <td key={to} className="p-2 tabular-nums">
                  {movements.find((item) => item.from === from && item.to === to)?.count ?? 0}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function SnapshotsPage({ searchParams }: PageProps) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const scope = await scopeFor(access.data.viewer, "readiness", "read");
  const params = await searchParams;
  const snapshots = await listSnapshots(scope);
  const completed = snapshots.filter((item) => item.status === "complete" && !item.hiddenAt);
  const requestedId = first(params.snapshotId);
  const selectedId = completed.find((item) => item.id === requestedId)?.id ?? completed[0]?.id;
  const query = SNAPSHOT_LIST.fromSearchParams({ ...params, snapshotId: selectedId });
  const allRows = selectedId
    ? await getSnapshotRows(scope, {
        ...SNAPSHOT_LIST.defaults(),
        filters: { snapshotId: selectedId },
      })
    : [];
  const rows = selectedId ? await getSnapshotRows(scope, query) : [];
  const campuses = [...new Map(allRows.map((row) => [row.campusId, row.campusName])).entries()];
  const batches = [...new Map(allRows.map((row) => [row.batchId, row.batchLabel])).entries()];
  const beforeId = first(params.before);
  const afterId = first(params.after);
  const comparison =
    beforeId && afterId && beforeId !== afterId
      ? await compareSnapshots(scope, beforeId, afterId)
      : null;
  const exportUrl = `/api/v1/exports/snapshot.csv?${SNAPSHOT_LIST.toSearchParams(query).toString()}`;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header>
        <p className="text-sm text-text-muted">Mirai HQ · Readiness</p>
        <h1 className="text-2xl font-semibold">Quarterly snapshots</h1>
        <ExportMenu
          csvLabel="Export snapshot catalog CSV"
          csvHref="/api/v1/exports/snapshots.csv"
        />
        <p className="text-sm text-text-muted">
          Completed snapshots keep their original scoring rules and cohort membership.
        </p>
      </header>
      <SnapshotControls snapshots={snapshots} />
      <section className="space-y-3" aria-labelledby="browse-heading">
        <h2 id="browse-heading" className="text-lg font-semibold">
          Browse
        </h2>
        {completed.length ? (
          <>
            <form method="get" className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-sm">
                Snapshot
                <select
                  name="snapshotId"
                  defaultValue={selectedId}
                  className="rounded border border-border-strong bg-surface p-2"
                >
                  {completed.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Campus
                <select
                  name="campusId"
                  defaultValue={first(params.campusId) ?? ""}
                  className="rounded border border-border-strong bg-surface p-2"
                >
                  <option value="">All</option>
                  {campuses.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Batch
                <select
                  name="batchId"
                  defaultValue={first(params.batchId) ?? ""}
                  className="rounded border border-border-strong bg-surface p-2"
                >
                  <option value="">All</option>
                  {batches.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Category
                <select
                  name="category"
                  defaultValue={first(params.category) ?? ""}
                  className="rounded border border-border-strong bg-surface p-2"
                >
                  <option value="">All</option>
                  {CATEGORIES.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <button className="rounded bg-primary-solid px-4 py-2 text-on-primary">Apply</button>
            </form>
            <p>{rows.length} students</p>
            <ExportMenu csvHref={exportUrl} csvLabel="Export filtered CSV" />
            <div className="overflow-x-auto" role="region" aria-label="Snapshot rows" tabIndex={0}>
              <table className="w-full min-w-[45rem] text-left text-sm">
                <thead>
                  <tr>
                    <th className="p-2" scope="col">
                      Student
                    </th>
                    <th className="p-2" scope="col">
                      Campus
                    </th>
                    <th className="p-2" scope="col">
                      Batch
                    </th>
                    <th className="p-2" scope="col">
                      Score
                    </th>
                    <th className="p-2" scope="col">
                      Category
                    </th>
                    <th className="p-2" scope="col">
                      Cohort rank
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 100).map((row) => (
                    <tr key={row.studentId} className="border-t border-border-subtle">
                      <th className="p-2 font-medium" scope="row">
                        {row.studentName}
                      </th>
                      <td className="p-2">{row.campusName}</td>
                      <td className="p-2">{row.batchLabel}</td>
                      <td className="p-2">{row.total}</td>
                      <td className="p-2">{row.category}</td>
                      <td className="p-2">
                        {row.batchRank ?? "—"} / {row.batchSize ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 100 ? (
              <p className="text-sm">
                Showing first 100 rows. Export CSV for the complete filtered set.
              </p>
            ) : null}
          </>
        ) : (
          <p>No completed snapshots yet.</p>
        )}
      </section>
      <section className="space-y-3" aria-labelledby="compare-heading">
        <h2 id="compare-heading" className="text-lg font-semibold">
          Compare snapshots
        </h2>
        {completed.length > 1 ? (
          <>
            <form method="get" className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-sm">
                Earlier
                <select
                  name="before"
                  defaultValue={beforeId ?? completed[1]?.id}
                  className="rounded border border-border-strong bg-surface p-2"
                >
                  {completed.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Later
                <select
                  name="after"
                  defaultValue={afterId ?? completed[0]?.id}
                  className="rounded border border-border-strong bg-surface p-2"
                >
                  {completed.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <button className="rounded bg-primary-solid px-4 py-2 text-on-primary">
                Compare
              </button>
            </form>
            {comparison ? (
              <div className="space-y-4">
                <p>
                  {comparison.matchedStudents} students in both snapshots.{" "}
                  {comparison.scoringRulesChanged
                    ? "Scoring rules changed."
                    : "Scoring rules unchanged."}
                </p>
                <div>
                  <h3 className="font-semibold">Category movements</h3>
                  <MovementMatrix
                    movements={comparison.movements}
                    label="Category movement matrix"
                  />
                </div>
                <div>
                  <h3 className="font-semibold">Campus average change</h3>
                  <ul>
                    {comparison.campuses.map((item) => (
                      <li key={item.id}>
                        {item.label}: {item.averageDelta >= 0 ? "+" : ""}
                        {item.averageDelta.toFixed(1)} ({item.count} students)
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="font-semibold">Batch average change</h3>
                  <ul>
                    {comparison.batches.map((item) => (
                      <li key={item.id}>
                        {item.label}: {item.averageDelta >= 0 ? "+" : ""}
                        {item.averageDelta.toFixed(1)} ({item.count} students)
                      </li>
                    ))}
                  </ul>
                </div>
                <section className="space-y-2" aria-label="Campus category movements">
                  <h3 className="font-semibold">Campus category movements</h3>
                  {comparison.campuses.map((item) => (
                    <details key={item.id}>
                      <summary className="cursor-pointer">{item.label}</summary>
                      <MovementMatrix
                        movements={item.movements}
                        label={`${item.label} category movement matrix`}
                      />
                    </details>
                  ))}
                </section>
                <section className="space-y-2" aria-label="Batch category movements">
                  <h3 className="font-semibold">Batch category movements</h3>
                  {comparison.batches.map((item) => (
                    <details key={item.id}>
                      <summary className="cursor-pointer">{item.label}</summary>
                      <MovementMatrix
                        movements={item.movements}
                        label={`${item.label} category movement matrix`}
                      />
                    </details>
                  ))}
                </section>
              </div>
            ) : null}
          </>
        ) : (
          <p>Two completed snapshots are needed for comparison.</p>
        )}
      </section>
    </div>
  );
}
