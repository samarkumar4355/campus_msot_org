import { and, eq, inArray, lte, ne, or } from "drizzle-orm";
import { z } from "zod";

import { schema, withTransaction, type Executor } from "@campus-msot/db";

import { PDF_PROMPT_ROWS, PDF_TTL_MS, humanize } from "./pdf-shared";

import type { JobDefinition } from "../jobs/worker";

const pdfJobSchema = z.strictObject({ exportId: z.uuid() });
const purgeSchema = z.strictObject({ kind: z.literal("expired_exports") });

export async function renderPdfExport(
  id: string,
  db: Executor,
  now = new Date(),
): Promise<Record<string, unknown>> {
  return withTransaction(db, async (tx) => {
    const [job] = await tx
      .select()
      .from(schema.exportJob)
      .where(eq(schema.exportJob.id, id))
      .for("update");
    if (!job || job.status === "ready" || job.status === "expired" || job.status === "failed")
      return { outcome: "skipped" };
    if (job.expiresAt.getTime() <= now.getTime()) {
      await tx
        .update(schema.exportJob)
        .set({ status: "expired", document: null, file: null })
        .where(eq(schema.exportJob.id, id));
      return { outcome: "expired" };
    }
    if (!job.document) throw new Error("Missing PDF export snapshot.");
    await tx.update(schema.exportJob).set({ status: "running" }).where(eq(schema.exportJob.id, id));
    const { renderExportDocument } = await import("./pdf-renderer");
    const file = await renderExportDocument(job.document);
    // Do not extend the original deadline if rendering completes after expiration.
    const expired = job.expiresAt.getTime() <= Date.now();
    await tx
      .update(schema.exportJob)
      .set({ status: expired ? "expired" : "ready", file: expired ? null : file, document: null })
      .where(eq(schema.exportJob.id, id));
    if (!expired && job.rowCount > PDF_PROMPT_ROWS) {
      await tx
        .insert(schema.notification)
        .values({
          userId: job.requestedBy,
          kind: "export.ready",
          eventKey: `export:${id}`,
          payload: {
            title: `${humanize(job.listKey)} PDF is ready`,
            message: "Your export is ready to download for 24 hours from the request time.",
            href: `/api/v1/exports/download/${id}`,
          },
        })
        .onConflictDoNothing();
    }
    return { outcome: expired ? "expired" : "ready", rowCount: job.rowCount };
  });
}

export async function purgeExpiredExports(db: Executor, now = new Date()): Promise<number> {
  const rows = await db
    .update(schema.exportJob)
    .set({ file: null, document: null, status: "expired" })
    .where(
      and(
        or(
          lte(schema.exportJob.expiresAt, now),
          lte(schema.exportJob.createdAt, new Date(now.getTime() - PDF_TTL_MS)),
        ),
        ne(schema.exportJob.status, "expired"),
      ),
    )
    .returning({ id: schema.exportJob.id });
  await db
    .delete(schema.notification)
    .where(
      and(
        eq(schema.notification.kind, "export.ready"),
        lte(schema.notification.createdAt, new Date(now.getTime() - PDF_TTL_MS)),
      ),
    );
  return rows.length;
}

export const exportPdfJob: JobDefinition<z.output<typeof pdfJobSchema>> = {
  name: "export.pdf",
  schema: pdfJobSchema,
  singletonKey: (data) => `export:${data.exportId}`,
  handler: (data, context) => renderPdfExport(data.exportId, context.db),
  onFinalFailure: async (data, context) => {
    await context.db
      .update(schema.exportJob)
      .set({ status: "failed", document: null, file: null })
      .where(
        and(
          eq(schema.exportJob.id, data.exportId),
          inArray(schema.exportJob.status, ["queued", "running"]),
        ),
      );
  },
};

export const purgeExportsJob: JobDefinition<z.output<typeof purgeSchema>> = {
  name: "maintenance.exports.purge",
  schema: purgeSchema,
  singletonKey: () => "expired_exports",
  schedule: { cron: "*/5 * * * *", data: { kind: "expired_exports" } },
  handler: async (_data, context) => ({ purged: await purgeExpiredExports(context.db) }),
};
