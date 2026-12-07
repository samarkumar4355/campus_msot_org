import Link from "next/link";
import { notFound } from "next/navigation";

import { ForbiddenError, ValidationError } from "@campus-msot/core/authz";
import { getAnalyticsOptions, getReport } from "@campus-msot/core/dal";
import {
  REPORT_KEYS,
  REPORT_LIST,
  REPORT_TITLES,
  reportKeySchema,
  type ReportKey,
  type ReportQuery,
} from "@campus-msot/core/list";

import { AnalyticsChart, AnalyticsFiltersForm, displayMetric } from "./analytics-views";

import { ExportMenu } from "@/components/exports/export-menu";
import { PermissionDenied } from "@/components/ui/feedback";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { operationalScope } from "@/lib/operational-pages";
import { checkAdminZoneAccess, checkHqZoneAccess } from "@/lib/zone-guards";

const REPORT_NOTES: Readonly<Record<ReportKey, string>> = {
  "campus-comparison":
    "Participation counts students with an active platform link. Throughput counts review decisions in each IST week; decision time runs from submission to that decision.",
  readiness:
    "Current groups use the selected/current session year map. Quarterly groups retain snapshot campus and batch; hidden/incomplete snapshots are excluded. Scoring-rule changes can affect trends.",
  "profile-adoption":
    "Current completion uses required fields and links. History shows retained first-completion timestamps and link creation events, including retained inactive links. Earlier roster percentages cannot be reconstructed from these events.",
  coding:
    "Each month uses the latest retained observation per student and platform. Missing ratings and problem totals stay unknown. Historical observations are not current account statistics.",
  "open-source":
    "Monthly opened, merged and closed-unmerged events use their own event dates in IST. Only qualifying PRs on active linked accounts are included. Contributors and organisations are distinct within each month.",
  verification:
    "Project and achievement statuses use retained current records. Pending age is measured from submission. Approval rate counts verified decisions divided by all retained review decisions in the selected date window.",
  opportunities:
    "Each listing is counted once per targeted campus. Eligibility means at least one active filtered student matches roster year, degree and branch; applicants must check other eligibility conditions. Source mix is Manual. Date filters select listing creation; bookmarks are current saves for those listings. Bookmark creation dates are not retained.",
  sgpa: "SGPA is the only academic mark kept. Each semester row counts active students with an SGPA for that semester and their average SGPA.",
  "action-required":
    "One row per active/invited student, with permitted reason codes and next steps. Date filters select student creation dates for this current follow-up report.",
};

interface IndexProps {
  readonly zone: "hq" | "admin";
}
export async function ReportsIndex({ zone }: IndexProps) {
  const access = zone === "hq" ? await checkHqZoneAccess() : await checkAdminZoneAccess();
  if (!access.allowed) return null;
  return (
    <div className="min-w-0 space-y-4">
      <h1 className="text-2xl font-semibold">Reports</h1>
      <p>
        {zone === "hq"
          ? "All campuses, with campus and cohort filters."
          : "Reports for your assigned campus."}
      </p>
      <ol className="grid gap-3 sm:grid-cols-2">
        {REPORT_KEYS.map((key, index) => (
          <li key={key} className="rounded-card border border-border-subtle bg-card-bg p-4">
            <Link href={`/${zone}/reports/${key}`} className="font-semibold underline">
              {index + 1}. {REPORT_TITLES[key]}
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

export interface ReportRouteProps {
  readonly params: Promise<{ key: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}
interface ReportContentProps extends ReportRouteProps {
  readonly zone: "hq" | "admin";
}
export async function ReportContent({ zone, params, searchParams }: ReportContentProps) {
  const access = zone === "hq" ? await checkHqZoneAccess() : await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const parsedKey = reportKeySchema.safeParse((await params).key);
  if (!parsedKey.success) notFound();
  const key = parsedKey.data;
  const raw = await searchParams;
  const query = REPORT_LIST.fromSearchParams(raw);
  const scope = await operationalScope(
    access.data.viewer,
    "reports",
    `route.${zone}.reports`,
    query.filters.campusId,
  ).catch((error: unknown) => {
    if (error instanceof ForbiddenError) return null;
    throw error;
  });
  if (!scope) return <PermissionDenied whoCanSee="Campus Admins assigned to this campus." />;
  const options = await getAnalyticsOptions(scope);
  if (zone === "hq" && raw.campusId === undefined) {
    const selected = await readHqCampusFilter(options.campuses);
    if (selected) query.filters.campusId = selected.id;
  }
  const loaded = await (async () => {
    try {
      return { data: await getReport(scope, key, query), error: null };
    } catch (error: unknown) {
      if (error instanceof ValidationError)
        return { data: { rows: [], total: 0 }, error: error.message };
      throw error;
    }
  })();
  const base = `/${zone}/reports/${key}`;
  const href = (changes: Partial<ReportQuery>) =>
    `${base}?${REPORT_LIST.toSearchParams(REPORT_LIST.update(query, changes))}`;
  const csv = `/api/v1/exports/reports.${key}.csv?${REPORT_LIST.toSearchParams(query)}`;
  return (
    <div className="min-w-0 space-y-5" data-report={key}>
      <header className="space-y-2">
        <Link href={`/${zone}/reports`} className="underline">
          All reports
        </Link>
        <h1 className="text-2xl font-semibold">{REPORT_TITLES[key]}</h1>
        <p className="text-sm text-text-muted">{REPORT_NOTES[key]}</p>
        <p className="text-sm text-text-muted">
          Current student and activity figures cover active and invited students. Snapshot history
          retains its captured cohort. Work ownership follows the student&apos;s current campus;
          historical audit records keep their original campus.
        </p>
      </header>
      <AnalyticsFiltersForm action={base} filters={query.filters} options={options} />
      {loaded.error ? (
        <p role="alert">{loaded.error}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-4">
            <p data-report-total>{loaded.data.total} rows</p>
            <ExportMenu csvHref={csv} csvLabel="Export filtered CSV" />
            <span className="text-sm text-text-muted">
              The CSV contains the full filtered result set. The chart shows this table page.
            </span>
          </div>
          <AnalyticsChart
            title={`${REPORT_TITLES[key]} — chart`}
            rows={loaded.data.rows.map((row) => ({
              label: `${row.campus} · ${row.group} · ${row.period} · ${row.metric}`,
              value: row.value,
            }))}
          />
          <div
            className="max-w-full overflow-x-auto rounded border border-border-subtle"
            role="region"
            aria-label="Report table"
            tabIndex={0}
          >
            <table className="w-max min-w-full text-left text-sm [&_td]:align-top">
              <caption className="sr-only">{REPORT_TITLES[key]}</caption>
              <thead>
                <tr>
                  {(
                    [
                      ["campus", "Campus"],
                      ["group", "Group"],
                      ["period", "Period (IST)"],
                      ["metric", "Metric"],
                      ["value", "Value"],
                    ] as const
                  ).map(([sort, label]) => (
                    <th key={sort} scope="col" className="p-3">
                      <Link
                        className="underline"
                        href={href({
                          sort: {
                            key: sort,
                            dir:
                              query.sort.key === sort && query.sort.dir === "asc" ? "desc" : "asc",
                          },
                        })}
                      >
                        {label}
                      </Link>
                    </th>
                  ))}
                  <th scope="col" className="p-3">
                    Denominator
                  </th>
                  <th scope="col" className="p-3">
                    Unit
                  </th>
                  {key === "action-required" && (
                    <>
                      <th scope="col" className="p-3">
                        Student
                      </th>
                      <th scope="col" className="p-3">
                        Roll number
                      </th>
                      <th scope="col" className="p-3">
                        Reason codes
                      </th>
                      <th scope="col" className="p-3">
                        Next steps
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {loaded.data.rows.map((row, i) => (
                  <tr key={`${row.campusId}-${i}`} className="border-t border-border-subtle">
                    <td className="p-3">{row.campus}</td>
                    <td className="p-3">{row.group}</td>
                    <td className="p-3">{row.period}</td>
                    <th scope="row" className="p-3 font-normal">
                      {row.metric}
                    </th>
                    <td className="p-3">{displayMetric(row.value)}</td>
                    <td className="p-3">{displayMetric(row.denominator)}</td>
                    <td className="p-3">{row.unit}</td>
                    {key === "action-required" && (
                      <>
                        <td className="p-3">{row.student ?? "Hidden"}</td>
                        <td className="p-3">{row.rollNo ?? "Hidden"}</td>
                        <td className="min-w-64 max-w-md p-3">{row.reasons}</td>
                        <td className="min-w-64 max-w-md p-3">{row.nextStep}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!loaded.data.rows.length && <p>No observations for these filters.</p>}
          <nav aria-label="Report pagination" className="flex flex-wrap gap-4">
            {query.page > 1 && (
              <Link className="underline" href={href({ page: query.page - 1 })}>
                Previous page
              </Link>
            )}
            <span>
              Page {query.page} of {Math.max(1, Math.ceil(loaded.data.total / query.pageSize))}
            </span>
            {query.page * query.pageSize < loaded.data.total && (
              <Link className="underline" href={href({ page: query.page + 1 })}>
                Next page
              </Link>
            )}
          </nav>
        </>
      )}
    </div>
  );
}
