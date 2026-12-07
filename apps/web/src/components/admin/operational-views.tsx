import Link from "next/link";

import {
  ADMIN_TITLE_LABELS,
  type AuditFeedPage,
  type FollowupRow,
  type FollowupPage,
  type CampusTeamRow,
} from "@campus-msot/core/dal";
import {
  AUDIT_LIST,
  FOLLOWUP_LIST,
  type FOLLOWUP_REASON_CODES,
  type AuditQuery,
  type FollowupQuery,
} from "@campus-msot/core/list";

import type { ReactNode } from "react";

import { ExportMenu } from "@/components/exports/export-menu";
import { formatAbsolute } from "@/lib/format-time";

interface FollowupRowsProps {
  readonly rows: readonly FollowupRow[];
  readonly zone?: "admin" | "hq";
}
export function FollowupRows({ rows, zone = "admin" }: FollowupRowsProps) {
  if (!rows.length) return <p>No students need follow-up for these filters.</p>;
  return (
    <ul
      className="divide-y divide-border-subtle rounded-card border border-border-subtle"
      aria-label="Students needing follow-up"
    >
      {rows.map((row) => (
        <li key={row.id} className="space-y-3 p-4" data-followup-student={row.id}>
          <div>
            <Link
              className="font-semibold text-accent-text underline"
              href={`/${zone}/students/${row.id}${zone === "hq" ? `?campusId=${row.campusId}` : ""}`}
            >
              {row.fullName ?? "Name hidden"}
            </Link>
            <p className="text-sm text-text-muted">
              {row.rollNo ?? "Roll number hidden"} · {row.batch ?? "No active batch"}
            </p>
          </div>
          <ul className="space-y-2">
            {row.reasons.map((reason) => (
              <li key={`${reason.code}:${reason.detail}`} className="text-sm">
                <p>
                  <code className="break-words font-medium">{reason.code}</code> · {reason.detail}
                </p>
                <p className="text-text-muted">{reason.nextStep}</p>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

interface FollowupViewProps {
  readonly data: FollowupPage;
  readonly query: FollowupQuery;
  readonly batches: readonly { id: string; label: string }[];
  readonly reasonCodes: readonly (typeof FOLLOWUP_REASON_CODES)[number][];
}
export function FollowupView({ data, query, batches, reasonCodes }: FollowupViewProps) {
  const params = FOLLOWUP_LIST.toSearchParams(query);
  const pageHref = (page: number) =>
    `/admin/followup?${FOLLOWUP_LIST.toSearchParams({ ...query, page })}`;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Follow-up</h1>
      <p>
        One row per student, with reasons and next steps. Academic reasons follow your title and
        privacy permissions.
      </p>
      <form className="flex flex-wrap items-end gap-3" action="/admin/followup">
        <label>
          Student name or roll number
          <input
            className="block w-full rounded border p-2"
            name="q"
            defaultValue={query.filters.q ?? ""}
          />
        </label>
        <label>
          Reason
          <select
            className="block w-full rounded border p-2"
            name="reason"
            defaultValue={query.filters.reason ?? ""}
          >
            <option value="">All reasons</option>
            {reasonCodes.map((reason) => (
              <option key={reason} value={reason}>
                {reason.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label>
          Batch
          <select
            className="block w-full rounded border p-2"
            name="batchId"
            defaultValue={query.filters.batchId ?? ""}
          >
            <option value="">All batches</option>
            {batches.map((batch) => (
              <option key={batch.id} value={batch.id}>
                {batch.label}
              </option>
            ))}
          </select>
        </label>
        <button className="rounded border px-3 py-2" type="submit">
          Apply filters
        </button>
        <Link className="underline" href="/admin/followup">
          Clear filters
        </Link>
      </form>
      <div className="flex flex-wrap justify-between gap-3">
        <p>
          {data.total} {data.total === 1 ? "student needs" : "students need"} follow-up.
        </p>
        <ExportMenu
          csvHref={`/api/v1/exports/followup.csv?${params}`}
          csvLabel="Export follow-up CSV"
        />
      </div>
      <FollowupRows rows={data.rows} />
      <nav aria-label="Follow-up pages" className="flex gap-4">
        {query.page > 1 ? <Link href={pageHref(query.page - 1)}>Previous page</Link> : null}
        <span>Page {query.page}</span>
        {query.page * query.pageSize < data.total ? (
          <Link href={pageHref(query.page + 1)}>Next page</Link>
        ) : null}
      </nav>
    </div>
  );
}

interface TeamViewProps {
  readonly rows: readonly CampusTeamRow[];
  /** Signed-in user, so their own row has no remove button. */
  readonly viewerUserId?: string;
  /** Remove-access form per row (campus managers only). */
  readonly renderRemove?: (row: CampusTeamRow) => ReactNode;
  readonly children?: ReactNode;
}
const at = (value: string | null): string =>
  value ? formatAbsolute(new Date(value)) : "Not recorded";
export function TeamView({ rows, viewerUserId, renderRemove, children }: TeamViewProps) {
  const canRemove = renderRemove !== undefined && rows.length > 1;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Campus team</h1>
      <ExportMenu csvHref="/api/v1/exports/team.csv" />
      <p>
        People who run this campus. The president gives access to the next president and can remove
        access, but the campus always keeps at least one campus manager.
      </p>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Active campus administrator grants</caption>
            <thead>
              <tr>
                {[
                  "Title",
                  "Name",
                  "Last login",
                  "Last activity",
                  ...(canRemove ? ["Access"] : []),
                ].map((label) => (
                  <th key={label} className="p-3" scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border-subtle align-top">
                  <td className="p-3">{ADMIN_TITLE_LABELS[row.title]}</td>
                  <td className="p-3">
                    {row.name}
                    {row.userId === viewerUserId ? " (you)" : ""}
                  </td>
                  <td className="p-3">{at(row.lastLogin)}</td>
                  <td className="p-3">{at(row.lastActivity)}</td>
                  {canRemove ? (
                    <td className="p-3">
                      {row.userId === viewerUserId ? null : renderRemove(row)}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No active campus administrators.</p>
      )}
      {children}
    </div>
  );
}

interface AuditViewProps {
  readonly error?: string | undefined;
  readonly data: AuditFeedPage;
  readonly query: AuditQuery;
  readonly hq?: boolean;
  readonly campuses?: readonly { id: string; label: string }[];
}
export function AuditView({ data, query, hq = false, campuses = [], error }: AuditViewProps) {
  const base = hq ? "/hq/audit" : "/admin/activity";
  const recentDays =
    !query.filters.from && !query.filters.to ? query.filters.recentDays : undefined;
  const params = AUDIT_LIST.toSearchParams(query);
  const pageHref = (page: number) => `${base}?${AUDIT_LIST.toSearchParams({ ...query, page })}`;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">{hq ? "Audit log" : "Campus activity"}</h1>
      <p>
        {hq
          ? "Audit history across campuses, including academic changes."
          : "Your campus audit history. Sensitive fields and academic changes are hidden."}
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {recentDays ? (
        <p>Showing the last {recentDays} days. Apply date filters to change this range.</p>
      ) : null}
      <form className="flex flex-wrap items-end gap-3" action={base}>
        {recentDays ? <input type="hidden" name="recentDays" value={recentDays} /> : null}
        <label>
          Actor
          <input
            className="block w-full rounded border p-2"
            name="actor"
            defaultValue={query.filters.actor ?? ""}
          />
        </label>
        <label>
          Action
          <input
            className="block w-full rounded border p-2"
            name="action"
            defaultValue={query.filters.action ?? ""}
          />
        </label>
        <label>
          Entity
          <input
            className="block w-full rounded border p-2"
            name="entity"
            defaultValue={query.filters.entity ?? ""}
          />
        </label>
        <label>
          From date (IST)
          <input
            className="block w-full rounded border p-2"
            type="date"
            name="from"
            defaultValue={query.filters.from ?? ""}
          />
        </label>
        <label>
          Through date (IST)
          <input
            className="block w-full rounded border p-2"
            type="date"
            name="to"
            defaultValue={query.filters.to ?? ""}
          />
        </label>
        {hq ? (
          <label>
            Campus
            <select
              className="block w-full rounded border p-2"
              name="campusId"
              defaultValue={query.filters.campusId ?? ""}
            >
              <option value="">All campuses</option>
              {campuses.map((campus) => (
                <option key={campus.id} value={campus.id}>
                  {campus.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button className="rounded border px-3 py-2" type="submit">
          Apply filters
        </button>
        <Link className="underline" href={hq ? `${base}?campusId=` : base}>
          Clear filters
        </Link>
      </form>
      <div className="flex flex-wrap justify-between gap-3">
        <p>
          {data.total} {data.total === 1 ? "audit entry" : "audit entries"}.
        </p>
        <ExportMenu csvHref={`/api/v1/exports/audit.csv?${params}`} csvLabel="Export audit CSV" />
      </div>
      {data.rows.length ? (
        <ol className="space-y-4" aria-label="Audit entries">
          {data.rows.map((row) => (
            <li
              key={row.id}
              className="space-y-3 rounded-card border border-border-subtle p-4"
              data-audit-id={row.id}
            >
              <div className="flex flex-wrap justify-between gap-2">
                <p className="break-words font-semibold">
                  {row.actor} · {row.action}
                </p>
                <time dateTime={row.at} className="text-sm text-text-muted">
                  {at(row.at)}
                </time>
              </div>
              <p className="break-all text-sm">
                {row.entityType}
                {row.entityId ? ` · ${row.entityId}` : ""}
                {hq ? ` · ${row.campus ?? "Global / former campus"}` : ""}
              </p>
              {row.redacted ? (
                <p className="text-sm text-text-muted">Sensitive values hidden.</p>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                {(["before", "after"] as const).map((key) => (
                  <div key={key} className="min-w-0">
                    <h2 className="text-sm font-medium">{key === "before" ? "Before" : "After"}</h2>
                    <pre className="whitespace-pre-wrap break-all text-xs">
                      {row[key] === null ? "No visible values" : JSON.stringify(row[key], null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
              {row.metadata ? (
                <details>
                  <summary>Audit context</summary>
                  <pre className="whitespace-pre-wrap break-all text-xs">
                    {JSON.stringify(row.metadata, null, 2)}
                  </pre>
                </details>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p>No audit entries match these filters.</p>
      )}
      <nav aria-label="Audit pages" className="flex gap-4">
        {query.page > 1 ? <Link href={pageHref(query.page - 1)}>Previous page</Link> : null}
        <span>Page {query.page}</span>
        {query.page * query.pageSize < data.total ? (
          <Link href={pageHref(query.page + 1)}>Next page</Link>
        ) : null}
      </nav>
    </div>
  );
}
