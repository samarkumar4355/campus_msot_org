import { z } from "zod";

import { requireFreshAuth } from "@campus-msot/core/auth";
import { can, ForbiddenError, routeHandler } from "@campus-msot/core/authz";
import {
  consumeOwnExportQuota,
  createCsvStream,
  getOwnDataExport,
  ownDataCsvRows,
} from "@campus-msot/core/exports";

const audit = new WeakMap<Response, Record<string, unknown>>();
export const handlePostOwnExport = routeHandler(
  {
    key: "api.exports.own",
    module: "exports",
    policy: async (viewer, _input, ctx) => {
      const decision = can(viewer, "exports:own_data", { studentId: viewer.student?.id });
      if (!viewer.authenticated || !decision.allowed || !viewer.student)
        throw new ForbiddenError("Only students can export their own data.");
      requireFreshAuth(viewer.session, 15);
      return { viewer, scope: await ctx.scopeFor("profile", "read", { studentContext: true }) };
    },
    audit: {
      action: "export.own_data",
      entityType: "student",
      entityId: ({ policy }) => policy.scope.ownStudentId,
      campusId: ({ policy }) => policy.viewer.student?.campusId ?? null,
      meta: ({ result }) => audit.get(result),
    },
  },
  z.strictObject({ format: z.enum(["json", "csv"]) }),
  async ({ policy, input, tx }) => {
    const limit = await consumeOwnExportQuota(policy.viewer.userId, tx);
    const meta = {
      list_key: "own_data",
      format: input.format,
      filters: {},
      contains_sensitive: true,
    };
    if (!limit.allowed) {
      const response = Response.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: "You can download your data three times per IST day.",
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
      );
      audit.set(response, { ...meta, outcome: "rate_limited", row_count: 0, columns: [] });
      return response;
    }
    const data = await getOwnDataExport(policy.scope, tx);
    const rows = ownDataCsvRows(data);
    const columns = ["section", "record", "field", "value"] as const;
    const body =
      input.format === "json"
        ? JSON.stringify(data, null, 2)
        : createCsvStream({
            rows,
            columns: columns.map((key) => ({
              key,
              header: key,
              value: (row: (typeof rows)[number]) => row[key],
            })),
          });
    const response = new Response(body, {
      headers: {
        "Content-Type":
          input.format === "json" ? "application/json; charset=utf-8" : "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="my-data-${data.generatedAt.slice(0, 10)}.${input.format}"`,
      },
    });
    audit.set(response, {
      ...meta,
      outcome: "downloaded",
      row_count: rows.length,
      columns: input.format === "json" ? Object.keys(data) : columns,
    });
    return response;
  },
);
