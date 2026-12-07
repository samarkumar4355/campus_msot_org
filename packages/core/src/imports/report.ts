/**
 * Downloadable import report (plan.md §14.1.1 step 6; Prompt 9.3): one CSV row per uploaded row with
 * its outcome, changes, rejection reasons and activation-email outcome. Built on the Phase 8 CSV
 * utilities, so it has the UTF-8 BOM and formula-injection escaping of every export.
 */
import { getDb, type Executor } from "@campus-msot/db";

import { createCsvStream } from "../exports/csv";
import { listAllImportJobRows, type ImportJobRowView, type ImportJobView } from "./jobs";

import type { Scope } from "../authz";

export function describeImportChange(d: ImportJobRowView["diff"][number]): string {
  if (d.kind === "clear") return `${d.label}: cleared (was ${d.before ?? "empty"})`;
  if (d.kind === "set") return `${d.label}: ${d.after ?? ""}`;
  return `${d.label}: ${d.before ?? "empty"} -> ${d.after ?? "empty"}`;
}

/** Outcome of a row given the job's status (a planned create only "happened" once applied). */
export function importRowOutcome(
  job: Pick<ImportJobView, "status">,
  row: ImportJobRowView,
): string {
  if (row.action === "reject") return "rejected";
  if (row.action === "unchanged") return "unchanged";
  const verb = row.action === "create" ? "created" : "updated";
  if (job.status === "applied") return verb;
  if (job.status === "validated") return `will be ${verb}`;
  return `not applied (${job.status})`;
}

const REPORT_COLUMNS = [
  { key: "row_no", header: "Row", value: (r: ImportJobRowView) => r.rowNo },
  { key: "roll_no", header: "Roll number", value: (r: ImportJobRowView) => r.rollNo },
  { key: "planned_action", header: "Planned action", value: (r: ImportJobRowView) => r.action },
  { key: "outcome", header: "Outcome", value: (_r: ImportJobRowView) => "" },
  {
    key: "changes",
    header: "Changes",
    value: (r: ImportJobRowView) => r.diff.map(describeImportChange).join("; "),
  },
  {
    key: "errors",
    header: "Rejection reasons",
    value: (r: ImportJobRowView) => r.errors.map((e) => e.message).join("; "),
  },
  {
    key: "activation_email",
    header: "Activation email",
    value: (r: ImportJobRowView) => r.activationOutcome ?? "",
  },
] as const;

export interface ImportReportCsv {
  readonly job: ImportJobView;
  readonly filename: string;
  readonly rowCount: number;
  readonly columns: readonly string[];
  readonly stream: ReadableStream<Uint8Array>;
}

/** Build the report CSV of a job within `scope` (outside the scope → `NotFoundError`). */
export async function buildImportReportCsv(
  scope: Scope,
  jobId: string,
  db: Executor = getDb(),
): Promise<ImportReportCsv> {
  const { job, rows } = await listAllImportJobRows(scope, jobId, db);
  const columns = REPORT_COLUMNS.map((c) =>
    c.key === "outcome" ? { ...c, value: (r: ImportJobRowView) => importRowOutcome(job, r) } : c,
  );
  return {
    job,
    filename: `import-report-${job.id.slice(0, 8)}-${job.createdAt.toISOString().slice(0, 10)}.csv`,
    rowCount: rows.length,
    columns: columns.map((c) => c.key),
    stream: createCsvStream({ columns, rows, includeHumanHeaders: true }),
  };
}
