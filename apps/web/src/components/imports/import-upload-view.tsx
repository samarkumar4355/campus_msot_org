import Link from "next/link";

import type { ImportJobListItem } from "@campus-msot/core/imports";
import type { ReactNode } from "react";

import { ExportMenu } from "@/components/exports/export-menu";
import { EmptyState } from "@/components/ui/feedback";

const IST = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

const STATUS: Record<ImportJobListItem["status"], string> = {
  validated: "Awaiting confirmation",
  confirmed: "Confirmed",
  applied: "Applied",
  failed: "Failed",
  expired: "Expired",
  cancelled: "Cancelled",
};

/** Column guide (plan.md §14.1.2; academic columns arrive in Phase 15) and recent imports. */
export function ImportUploadView({
  zone,
  title,
  form,
  recent,
  canUsePhone,
  campusId,
}: {
  readonly zone: "admin" | "hq";
  readonly title: string;
  readonly form: ReactNode;
  readonly recent: readonly ImportJobListItem[];
  readonly canUsePhone: boolean;
  readonly campusId?: string;
}) {
  const columns: [string, string][] = [
    ["roll_no", "Required. Trimmed and upper-cased; matches an existing student of this campus."],
    ["name", "Required for new students (2–120 characters)."],
    ["email", "Required for new students. Must be on an allowed student domain."],
    ["year", "Required for new students (1–6). Picks the batch mapped to that year this session."],
    ["section", "Optional. Must exist in that batch."],
    ...(canUsePhone
      ? ([["phone", "Optional. +91… (E.164) or a 10-digit Indian mobile number."]] as [
          string,
          string,
        ][])
      : []),
    ["track", "Optional."],
    [
      "github, linkedin, leetcode",
      "Optional. A username or profile link (e.g. github.com/asha-dev, linkedin.com/in/asha-rao).",
    ],
    [
      "codeforces, codechef, gfg, hackerrank",
      "Optional. A username or profile link. A handle already linked to another student rejects the row.",
    ],
  ];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-text-muted">
          <Link href={`/${zone}/students`} className="underline">
            Students
          </Link>{" "}
          / Import
        </p>
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="text-sm text-text-muted">
          Upload a roster CSV to preview new students, updates and rejected rows. Nothing changes
          until you confirm.
        </p>
      </div>

      <section className="rounded-card border border-border-subtle bg-card-bg p-5">{form}</section>

      <section aria-labelledby="import-columns" className="flex flex-col gap-2">
        <h2 id="import-columns" className="text-lg font-semibold">
          Columns
        </h2>
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
          {columns.map(([name, rule]) => (
            <div key={name} className="contents">
              <dt className="font-mono font-medium">{name}</dt>
              <dd className="mb-2 text-text-muted sm:mb-0">{rule}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-text-muted">
          An empty cell means “no change”. To clear section{canUsePhone ? ", phone" : ""}, track or
          a handle, write <code className="font-mono">__CLEAR__</code>. Students are never
          deactivated by an import. Campus MSOT keeps only SGPA: mark columns such as cgpa or
          attendance_pct are refused, and SGPA has its own import.
          {canUsePhone ? null : " The phone column is available to staff campus admins only."}
        </p>
      </section>

      <section aria-labelledby="import-recent" className="flex flex-col gap-2">
        <h2 id="import-recent" className="text-lg font-semibold">
          Recent imports
        </h2>
        <ExportMenu
          csvHref={`/api/v1/exports/imports.csv${campusId ? `?campusId=${campusId}` : ""}`}
        />
        {recent.length === 0 ? (
          <EmptyState
            title="No imports yet"
            description="Uploaded files appear here with their status."
            action={null}
          />
        ) : (
          <ul className="divide-y divide-border-subtle rounded-card border border-border-subtle">
            {recent.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div>
                  <Link href={`/${zone}/imports/${job.id}`} className="font-medium underline">
                    {job.fileName}
                  </Link>
                  <p className="text-sm text-text-muted">
                    {zone === "hq" ? `${job.campusLabel} · ` : ""}
                    {IST.format(job.createdAt)} IST · {job.summary.totalRows} rows
                  </p>
                </div>
                <span className="text-sm">{STATUS[job.status]}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
