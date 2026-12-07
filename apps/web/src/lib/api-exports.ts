import { z } from "zod";

import { requireFreshAuth } from "@campus-msot/core/auth";
import {
  can,
  ForbiddenError,
  NotFoundError,
  routeHandler,
  type RoutePolicyEvalContext,
  type Scope,
  type Viewer,
} from "@campus-msot/core/authz";
import {
  getExportList,
  type ParsedExportParams,
  type RegisteredExportList,
} from "@campus-msot/core/exports";

interface ExportPolicyContext {
  readonly scope: Scope;
  readonly list: RegisteredExportList;
  readonly parsed: ParsedExportParams;
}

interface ExportAuditRecord {
  readonly campusId: string | null;
  readonly meta: {
    readonly list_key: string;
    readonly format: "csv";
    readonly filters: Readonly<Record<string, unknown>>;
    readonly row_count: number;
    readonly columns: readonly string[];
    readonly contains_sensitive: boolean;
  };
}

const AUDIT_BY_RESPONSE = new WeakMap<Response, ExportAuditRecord>();

function parseCsvListKey(url: URL): string | null {
  const match = url.pathname.match(/\/api\/v1\/exports\/([^/]+)\.csv$/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

async function exportCsvPolicy(
  viewer: Viewer,
  _input: unknown,
  ctx: RoutePolicyEvalContext,
): Promise<ExportPolicyContext> {
  const decision = can(viewer, "exports:list", {});
  if (!decision.allowed) {
    throw new ForbiddenError(decision.message, decision.reason);
  }

  const url = new URL(ctx.request.url);
  const listKey = parseCsvListKey(url);
  const list = listKey ? getExportList(listKey) : undefined;
  if (!list) {
    throw new NotFoundError("Export list not found.");
  }

  const parsed = list.parseParams(url.searchParams);
  const scope = await ctx.scopeFor(
    list.module,
    "read",
    parsed.requestedCampusId ? { requestedCampusId: parsed.requestedCampusId } : undefined,
  );
  if (list.exportColumns(scope.audience, parsed.columns).some((column) => column.sensitive))
    requireFreshAuth(viewer.session, 15);

  return { scope, list, parsed };
}

/**
 * `GET /api/v1/exports/[list].csv?{filters}` through `routeHandler()`.
 * Reuses the list's strict filter schema & scoped unpaginated SQL query, filters columns by the
 * requester's audience, streams UTF-8 BOM CSV with `csv-stringify`, and audits `export.csv`.
 */
export const handleGetExportCsv = routeHandler(
  {
    key: "api.exports.csv",
    module: "exports",
    policy: exportCsvPolicy,
    audit: {
      action: "export.csv",
      entityType: "export",
      entityId: ({ policy }) => policy.list.key,
      campusId: ({ result }) => AUDIT_BY_RESPONSE.get(result)?.campusId ?? null,
      meta: ({ result }) => AUDIT_BY_RESPONSE.get(result)?.meta,
    },
  },
  // Full URLSearchParams validation (including multi-value params) happens inside `list.parseParams`.
  z.record(z.string(), z.string()),
  async ({ policy, tx }) => {
    const prepared = await policy.list.runCsvExport(policy.scope, policy.parsed, tx);
    const campusId =
      policy.scope.campusIds === "all"
        ? (policy.parsed.requestedCampusId ?? null)
        : policy.scope.campusIds.length === 1
          ? policy.scope.campusIds[0]
          : null;

    const response = new Response(prepared.stream, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${prepared.filename}"`,
      },
    });

    AUDIT_BY_RESPONSE.set(response, {
      campusId,
      meta: {
        list_key: prepared.listKey,
        format: "csv",
        filters: prepared.filters,
        row_count: prepared.rowCount,
        columns: [...prepared.columns],
        contains_sensitive: prepared.containsSensitive,
      },
    });

    return response;
  },
);
