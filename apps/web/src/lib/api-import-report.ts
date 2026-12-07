import { z } from "zod";

import { requireFreshAuth } from "@campus-msot/core/auth";
import {
  can,
  ForbiddenError,
  NotFoundError,
  routeHandler,
  UnauthenticatedError,
  type RoutePolicyEvalContext,
  type Scope,
  type Viewer,
} from "@campus-msot/core/authz";
import { buildImportReportCsv } from "@campus-msot/core/imports";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ReportPolicyContext {
  readonly scope: Scope;
  readonly jobId: string;
}

interface ReportAudit {
  readonly campusId: string;
  readonly rowCount: number;
  readonly columns: readonly string[];
}

const AUDIT_BY_RESPONSE = new WeakMap<Response, ReportAudit>();

function parseJobId(url: URL): string | null {
  const match = url.pathname.match(/\/api\/v1\/imports\/([^/]+)\/report$/);
  const id = match?.[1];
  return id && UUID_RE.test(id) ? id : null;
}

async function reportPolicy(
  viewer: Viewer,
  _input: unknown,
  ctx: RoutePolicyEvalContext,
): Promise<ReportPolicyContext> {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  // Campus managers run imports; HQ is view-only but still reads every import report.
  const decision = can(viewer, "imports:students", {});
  const scope = await ctx.scopeFor("imports", "read");
  if (!decision.allowed && scope.audience !== "super_admin")
    throw new ForbiddenError(decision.message, decision.reason);
  const jobId = parseJobId(new URL(ctx.request.url));
  if (!jobId) throw new NotFoundError("Import not found.");
  requireFreshAuth(viewer.session, 15);
  return { scope, jobId };
}

/**
 * `GET /api/v1/imports/[jobId]/report` (Prompt 9.3; plan.md §14.1.1 step 6): the row-outcome report
 * of an import as CSV (Phase 8 CSV writer: BOM, formula-injection escaping). A job outside the
 * caller's scope is 404. Audited as `export.csv` (`list_key: "imports.report"`) with its row count.
 */
export const handleGetImportReport = routeHandler(
  {
    key: "api.imports.report",
    module: "imports",
    policy: reportPolicy,
    audit: {
      action: "export.csv",
      entityType: "import_job",
      entityId: ({ policy }) => policy.jobId,
      campusId: ({ result }) => AUDIT_BY_RESPONSE.get(result)?.campusId ?? null,
      meta: ({ result, policy }) => {
        const audit = AUDIT_BY_RESPONSE.get(result);
        return {
          list_key: "imports.report",
          format: "csv",
          filters: { jobId: policy.jobId },
          row_count: audit?.rowCount ?? 0,
          columns: audit?.columns ?? [],
          contains_sensitive: true,
        };
      },
    },
  },
  z.record(z.string(), z.string()),
  async ({ policy, tx }) => {
    const report = await buildImportReportCsv(policy.scope, policy.jobId, tx);
    const response = new Response(report.stream, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${report.filename}"`,
      },
    });
    AUDIT_BY_RESPONSE.set(response, {
      campusId: report.job.campusId,
      rowCount: report.rowCount,
      columns: report.columns,
    });
    return response;
  },
);
