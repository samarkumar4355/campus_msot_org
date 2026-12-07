import { z } from "zod";

import { can, ForbiddenError, NotFoundError, routeHandler } from "@campus-msot/core/authz";
import {
  getExportList,
  getExportNotices,
  getOwnPdfExport,
  PDF_PROMPT_ROWS,
  requestPdfExport,
} from "@campus-msot/core/exports";

const inputSchema = z.strictObject({
  columns: z.array(z.string().min(1)).min(1).max(100).optional(),
});
const auditResponses = new WeakMap<Response, { id: string; meta: Record<string, unknown> }>();

function decodeListKey(raw: string | undefined): string {
  if (!raw) throw new NotFoundError();
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new NotFoundError();
  }
}

export const handlePostExportPdf = routeHandler(
  {
    key: "api.exports.pdf",
    module: "exports",
    policy: async (viewer, _input, ctx) => {
      const decision = can(viewer, "exports:list", {});
      if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
      if (!viewer.authenticated) throw new ForbiddenError();
      const url = new URL(ctx.request.url);
      const raw = url.pathname.match(/\/exports\/([^/]+)\/pdf$/)?.[1];
      const list = getExportList(decodeListKey(raw));
      if (!list) throw new NotFoundError();
      const parsed = list.parseParams(url.searchParams);
      const scope = await ctx.scopeFor(
        list.module,
        "read",
        parsed.requestedCampusId ? { requestedCampusId: parsed.requestedCampusId } : undefined,
      );
      return { viewer, list, parsed, scope };
    },
    audit: {
      action: "export.pdf",
      entityType: "export",
      entityId: ({ result }) => auditResponses.get(result)?.id,
      campusId: ({ policy }) =>
        policy.scope.campusIds === "all"
          ? (policy.parsed.requestedCampusId ?? null)
          : (policy.scope.campusIds[0] ?? null),
      meta: ({ result }) => auditResponses.get(result)?.meta,
    },
  },
  inputSchema,
  async ({ policy, input, tx }) => {
    const job = await requestPdfExport({ ...policy, columns: input.columns, db: tx });
    const response = Response.json(
      {
        id: job.id,
        status: job.status,
        rowCount: job.rowCount,
        mode: job.rowCount <= PDF_PROMPT_ROWS ? "prompt" : "queued",
        expiresAt: job.expiresAt.toISOString(),
        statusUrl: `/api/v1/exports/status/${job.id}`,
        downloadUrl: `/api/v1/exports/download/${job.id}`,
      },
      { status: 202 },
    );
    auditResponses.set(response, {
      id: job.id,
      meta: {
        list_key: job.listKey,
        format: "pdf",
        filters: job.filters,
        row_count: job.rowCount,
        columns: job.columns,
        contains_sensitive: job.containsSensitive,
      },
    });
    return response;
  },
);

function exportId(request: Request): string {
  return new URL(request.url).pathname.split("/").at(-1) ?? "";
}

export const handleGetExportStatus = routeHandler(
  {
    key: "api.exports.status",
    module: "exports",
    policy: async (viewer, _input, ctx) => {
      if (!viewer.authenticated) throw new NotFoundError();
      return getOwnPdfExport(viewer, exportId(ctx.request), ctx.db);
    },
  },
  z.strictObject({}),
  ({ policy }) =>
    Promise.resolve(
      Response.json({
        id: policy.id,
        status: policy.status,
        rowCount: policy.rowCount,
        expiresAt: policy.expiresAt.toISOString(),
        downloadUrl: policy.status === "ready" ? `/api/v1/exports/download/${policy.id}` : null,
      }),
    ),
);

export const handleGetExportDownload = routeHandler(
  {
    key: "api.exports.download",
    module: "exports",
    policy: async (viewer, _input, ctx) => {
      if (!viewer.authenticated) throw new NotFoundError();
      const job = await getOwnPdfExport(viewer, exportId(ctx.request), ctx.db, undefined, true);
      if (job.status !== "ready" || !job.file) throw new NotFoundError();
      return job;
    },
  },
  z.strictObject({}),
  ({ policy }) =>
    Promise.resolve(
      new Response(new Uint8Array(policy.file!), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${policy.listKey.replace(/[^a-zA-Z0-9-]/g, "-")}-${policy.id}.pdf"`,
        },
      }),
    ),
);

export const handleGetExportNotices = routeHandler(
  {
    key: "api.exports.notices",
    module: "exports",
    policy: (viewer) => {
      if (!viewer.authenticated || !can(viewer, "exports:list", {}).allowed)
        throw new ForbiddenError();
      return viewer;
    },
  },
  z.strictObject({}),
  async ({ policy, tx }) => Response.json({ notices: await getExportNotices(policy, tx) }),
);

export const handleGetExportOptions = routeHandler(
  {
    key: "api.exports.options",
    module: "exports",
    policy: async (viewer, _input, ctx) => {
      if (!can(viewer, "exports:list", {}).allowed) throw new ForbiddenError();
      const url = new URL(ctx.request.url);
      const list = getExportList(
        decodeListKey(url.pathname.match(/\/exports\/([^/]+)\/options$/)?.[1]),
      );
      if (!list) throw new NotFoundError();
      const parsed = list.parseParams(url.searchParams);
      const scope = await ctx.scopeFor(
        list.module,
        "read",
        parsed.requestedCampusId ? { requestedCampusId: parsed.requestedCampusId } : undefined,
      );
      return { list, scope };
    },
  },
  z.record(z.string(), z.string()),
  ({ policy }) =>
    Promise.resolve(
      Response.json({
        listKey: policy.list.key,
        formats: policy.list.formats,
        columns: policy.list.exportColumns(policy.scope.audience),
      }),
    ),
);
