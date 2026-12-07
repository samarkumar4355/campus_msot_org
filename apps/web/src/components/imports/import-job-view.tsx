import Link from "next/link";

import type { ImportJobRowView, ImportJobView, ImportRowAction } from "@campus-msot/core/imports";

import { AcademicImportConfirmForm } from "@/components/academics/academic-import-form";
import { ExportMenu } from "@/components/exports/export-menu";
import { ImportConfirmForm, ImportSendActivationsForm } from "@/components/imports/import-forms";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState, StatTile } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/lib/cn";

const ACTION_LABELS: Record<ImportRowAction, string> = {
  create: "New student",
  update: "Update",
  unchanged: "Unchanged",
  reject: "Rejected",
};

const STATUS_LABELS: Record<ImportJobView["status"], string> = {
  validated: "Preview ready: not applied yet",
  confirmed: "Confirmed",
  applied: "Applied",
  failed: "Failed: nothing was changed",
  expired: "Expired: nothing was changed",
  cancelled: "Cancelled",
};

const ACTIVATION_LABELS = {
  queued: "Email queued",
  skipped: "No longer needs activation",
  sent: "Email sent",
  failed: "Email failed",
  rate_limited: "Rate-limited",
};

const IST = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

function SavedNotice({
  saved,
  emails,
  academic,
}: {
  saved?: string;
  emails?: string;
  academic: boolean;
}) {
  if (saved === "applied") {
    return (
      <Notice>
        {academic
          ? "Import applied. SGPA has been updated."
          : "Import applied. The roster now has the new and updated students."}
        {emails === "queued"
          ? " Activation emails are queued. Refresh to see delivery outcomes."
          : null}
        {emails === "error"
          ? " Activation emails could not be sent right now; use “Send activation emails” below."
          : null}
      </Notice>
    );
  }
  if (saved === "emails")
    return <Notice>Activation emails queued. Refresh to see delivery outcomes.</Notice>;
  return null;
}

function rowHref(base: string, action: ImportRowAction | null, page: number) {
  const params = new URLSearchParams();
  if (action) params.set("action", action);
  if (page > 1) params.set("page", String(page));
  const q = params.toString();
  return q ? `${base}?${q}` : base;
}

function DiffCell({ row }: { row: ImportJobRowView }) {
  if (row.action === "reject") {
    return (
      <ul className="list-disc pl-4 text-danger-fg">
        {row.errors.map((e, i) => (
          <li key={`${e.code}-${i}`}>{e.message}</li>
        ))}
      </ul>
    );
  }
  if (row.diff.length === 0) return <span className="text-text-muted">No changes</span>;
  return (
    <ul className="flex flex-col gap-0.5">
      {row.diff.map((d) => (
        <li key={d.field}>
          <span className="font-medium">{d.label}:</span>{" "}
          {d.kind === "clear" ? (
            <span>
              clear <span className="text-text-muted">(was {d.before ?? "empty"})</span>
            </span>
          ) : d.kind === "change" ? (
            <span>
              <span className="text-text-muted line-through">{d.before ?? "empty"}</span> →{" "}
              {d.after}
            </span>
          ) : (
            <span>{d.after}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function ImportJobView({
  zone,
  job,
  rows,
  total,
  page,
  pageSize,
  action,
  saved,
  emails,
}: {
  readonly zone: "admin" | "hq";
  readonly job: ImportJobView;
  readonly rows: readonly ImportJobRowView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly action: ImportRowAction | null;
  readonly saved?: string;
  readonly emails?: string;
}) {
  const academic = job.kind !== "students";
  const base = `/${zone}/imports/${job.id}`;
  const s = job.summary;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const filters: { key: ImportRowAction | null; label: string; count: number }[] = [
    { key: null, label: "All rows", count: s.totalRows },
    { key: "create", label: "New", count: s.createCount },
    { key: "update", label: "Updates", count: s.updateCount },
    { key: "unchanged", label: "Unchanged", count: s.unchangedCount },
    { key: "reject", label: "Rejected", count: s.rejectCount },
  ];
  const applicable = s.createCount + s.updateCount;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-text-muted">
          <Link href={`/${zone}/students`} className="underline">
            Students
          </Link>{" "}
          /{" "}
          <Link
            href={
              zone === "hq"
                ? `/hq/${academic ? "academics" : "students"}`
                : academic
                  ? "/admin/academics/import"
                  : "/admin/students/import"
            }
            className="underline"
          >
            Import
          </Link>{" "}
          / {job.fileName}
        </p>
        <h1 className="text-2xl font-semibold">Import preview · {job.campusLabel}</h1>
        <p className="text-sm text-text-muted">
          {STATUS_LABELS[job.status]} · uploaded {IST.format(job.createdAt)} IST
          {job.status === "validated" ? ` · confirm before ${IST.format(job.expiresAt)} IST` : null}
        </p>
      </div>

      <SavedNotice saved={saved} emails={emails} academic={academic} />
      {job.status === "failed" || job.status === "expired" ? (
        <Notice tone="warning">{job.failureReason ?? "This import was not applied."}</Notice>
      ) : null}

      <section aria-labelledby="import-summary" className="flex flex-col gap-3">
        <h2 id="import-summary" className="sr-only">
          Summary
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label={academic ? "New records" : "New students"} value={s.createCount} />
          <StatTile label="Updates" value={s.updateCount} />
          <StatTile label="Unchanged" value={s.unchangedCount} />
          <StatTile label="Rejected" value={s.rejectCount} />
        </div>
      </section>

      <section
        aria-labelledby="import-actions"
        className="flex flex-col gap-4 rounded-card border border-border-subtle bg-card-bg p-5"
      >
        <h2 id="import-actions" className="text-lg font-semibold">
          {job.status === "validated" ? "Confirm" : "Report"}
        </h2>
        {job.status === "validated" && zone === "hq" ? (
          <Notice tone="info">
            HQ is view-only. The campus manager of this campus confirms imports.
          </Notice>
        ) : job.status === "validated" ? (
          academic && s.rejectCount > 0 ? (
            <Notice tone="warning">
              Fix every rejected row and upload again. No records can be applied from this file.
            </Notice>
          ) : applicable > 0 ? (
            <>
              <p className="text-sm text-text-muted">
                Confirming re-checks every row against the current roster, then applies all{" "}
                {applicable} new and updated rows in one step. If anything fails, nothing is
                changed. Rejected rows are never applied: fix them in your file and upload it again.
              </p>
              {academic ? (
                <AcademicImportConfirmForm jobId={job.id} />
              ) : (
                <ImportConfirmForm zone={zone} jobId={job.id} createCount={s.createCount} />
              )}
            </>
          ) : (
            <p className="text-sm text-text-muted">
              There is nothing to apply: every row is unchanged or rejected. Fix the rejected rows
              in your file and upload it again.
            </p>
          )
        ) : null}
        {zone === "admin" && job.status === "applied" && job.pendingActivationCount > 0 ? (
          <ImportSendActivationsForm
            zone={zone}
            jobId={job.id}
            pending={job.pendingActivationCount}
          />
        ) : null}
        {job.status === "applied" &&
        job.activation.queued +
          job.activation.sent +
          job.activation.failed +
          job.activation.rateLimited +
          job.activation.skipped >
          0 ? (
          <p className="text-sm text-text-muted">
            Activation emails: {job.activation.queued} queued, {job.activation.sent} sent,{" "}
            {job.activation.failed} failed, {job.activation.rateLimited} rate-limited,{" "}
            {job.activation.skipped} skipped.
          </p>
        ) : null}
        <div>
          <ExportMenu
            csvLabel="Download report (CSV)"
            csvHref={`/api/v1/exports/imports.rows.csv?jobId=${job.id}&humanHeaders=true`}
          />
        </div>
      </section>

      <section aria-labelledby="import-rows" className="flex flex-col gap-3">
        <h2 id="import-rows" className="text-lg font-semibold">
          Rows
        </h2>
        <nav aria-label="Filter rows" className="flex flex-wrap gap-2">
          {filters.map((f) => (
            <Link
              key={f.label}
              href={rowHref(base, f.key, 1)}
              aria-current={f.key === action ? "page" : undefined}
              className={cn(
                buttonClasses(f.key === action ? "primary" : "secondary", "sm"),
                "gap-1",
              )}
            >
              {f.label} <span className="tabular-nums">({f.count})</span>
            </Link>
          ))}
        </nav>
        {rows.length === 0 ? (
          <EmptyState
            title="No rows in this view"
            description="Choose another filter above."
            action={null}
          />
        ) : (
          <div
            className="overflow-x-auto rounded-card border border-border-subtle"
            role="region"
            aria-labelledby="import-rows"
            tabIndex={0}
          >
            <table className="w-full min-w-[36rem] text-left text-sm">
              <caption className="sr-only">
                Import rows {action ? `(${ACTION_LABELS[action]})` : ""}, page {page} of {lastPage}
              </caption>
              <thead className="bg-surface-sunken text-text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Row
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Roll number
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Result
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Changes or reasons
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.rowNo} className="border-t border-border-subtle align-top">
                    <td className="px-3 py-2 tabular-nums">{r.rowNo}</td>
                    <td className="px-3 py-2 font-mono">{r.rollNo ?? "—"}</td>
                    <td className="px-3 py-2">
                      {ACTION_LABELS[r.action]}
                      {r.activationOutcome ? (
                        <span className="block text-text-muted">
                          {ACTIVATION_LABELS[r.activationOutcome]}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      <DiffCell row={r} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-sm text-text-muted">
          Row 1 is the first line after the header in your file.
        </p>
        {lastPage > 1 ? (
          <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
            {page > 1 ? (
              <Link href={rowHref(base, action, page - 1)} className="underline">
                Previous
              </Link>
            ) : null}
            <span>
              Page {page} of {lastPage}
            </span>
            {page < lastPage ? (
              <Link href={rowHref(base, action, page + 1)} className="underline">
                Next
              </Link>
            ) : null}
          </nav>
        ) : null}
      </section>
    </div>
  );
}
