import Link from "next/link";

import { ValidationError, scopeFor } from "@campus-msot/core/authz";
import {
  getAnalyticsOptions,
  getHqComparison,
  getHqSnapshotTrends,
  listHqCampusOptions,
} from "@campus-msot/core/dal";
import { COMPARISON_LIST } from "@campus-msot/core/list";
import { scoresUpdating } from "@campus-msot/core/scoring";

import { AnalyticsFiltersForm, HqComparisonView } from "@/components/analytics/analytics-views";
import { ExportMenu } from "@/components/exports/export-menu";
import { visibleNav, HQ_NAV } from "@/components/shells/nav-config";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata = {
  title: "Mirai HQ",
};

interface HqHomeProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}
export default async function HqHomePage({ searchParams }: HqHomeProps) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  // Only modules that are live are listed (nav-config convention: no dead links).
  const modules = visibleNav(HQ_NAV).filter((item) => item.href !== "/hq");
  const updating = await scoresUpdating();
  const selected = await readHqCampusFilter(await listHqCampusOptions(access.data.scope));
  const params = await searchParams;
  const query = COMPARISON_LIST.fromSearchParams(params);
  if (params.campusId === undefined && selected) query.filters.campusId = selected.id;
  const scope = await scopeFor(access.data.viewer, "reports", "read");
  const options = await getAnalyticsOptions(scope);
  const result = await (async () => {
    try {
      return {
        rows: await getHqComparison(scope, query.filters),
        trends: await getHqSnapshotTrends(scope, query.filters),
        error: null,
      };
    } catch (error: unknown) {
      if (error instanceof ValidationError) return { rows: [], trends: [], error: error.message };
      throw error;
    }
  })();
  const ist = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
  }).format(new Date());
  const quarterEnd = ["31/03", "30/06", "30/09", "31/12"].includes(ist);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div>
        <p className="text-sm text-text-muted">Mirai HQ Console</p>
        <h1 className="text-2xl font-semibold">Global Administration</h1>
      </div>

      <ExportMenu
        csvHref={`/api/v1/exports/campus.comparison.csv?${COMPARISON_LIST.toSearchParams(query)}`}
      />
      <AnalyticsFiltersForm action="/hq" filters={query.filters} options={options} />
      {result.error ? (
        <p role="alert">{result.error}</p>
      ) : (
        <HqComparisonView rows={result.rows} trends={result.trends} filters={query.filters} />
      )}

      <section className="flex flex-col gap-3 rounded-card border border-border-subtle bg-card-bg p-5">
        {selected ? (
          <Link href="/hq/campus-overview" className="text-accent-text underline">
            View {selected.label} campus overview (read-only)
          </Link>
        ) : (
          <p>Select a campus to open its read-only overview.</p>
        )}
        {quarterEnd ? (
          <p role="status" className="rounded border border-border-strong p-3">
            Quarter end: review scores and{" "}
            <Link href="/hq/readiness/snapshots" className="text-accent-text underline">
              create a readiness snapshot
            </Link>
            .
          </p>
        ) : null}
        {updating ? (
          <p role="status" className="rounded border border-border-strong p-3">
            Scores updating…
          </p>
        ) : null}
        <h2 className="text-base font-semibold">Available modules</h2>
        {modules.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {modules.map((item) => (
              <li key={item.id}>
                <Link href={item.href} className="text-accent-text underline">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="text-sm text-text-muted">Your Super Admin session with TOTP MFA is active.</p>
      </section>
    </div>
  );
}
