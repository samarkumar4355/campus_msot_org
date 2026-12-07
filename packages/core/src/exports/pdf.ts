import { and, desc, eq, getTableColumns, gt, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { campusCondition, JOB_RETRY_POLICY, schema, type Executor } from "@campus-msot/db";

import { requireFreshAuth } from "../auth";
import {
  can,
  ForbiddenError,
  NotFoundError,
  scopeFor,
  type AuthenticatedViewer,
  type Scope,
} from "../authz";
import { overviewFieldVisible } from "../dal/overview-predicates";
import { transactionQueue } from "../jobs/client";
import { formatIstIso } from "./csv";
import { getExportList, type ParsedExportParams, type RegisteredExportList } from "./define";
import { PDF_PROMPT_ROWS, PDF_TTL_MS, humanize } from "./pdf-shared";

export { PDF_PROMPT_ROWS, PDF_TTL_MS } from "./pdf-shared";

async function filterLabel(
  key: string,
  id: string,
  scope: Scope,
  db: Executor,
): Promise<string | undefined> {
  const lookup = (() => {
    switch (key) {
      case "batch":
      case "batchId":
        return db
          .select({ label: schema.batch.label })
          .from(schema.batch)
          .where(
            and(eq(schema.batch.id, id), campusCondition(schema.batch.campusId, scope.campusIds)),
          );
      case "sectionId":
        return db
          .select({ label: schema.section.code })
          .from(schema.section)
          .innerJoin(schema.batch, eq(schema.batch.id, schema.section.batchId))
          .where(
            and(eq(schema.section.id, id), campusCondition(schema.batch.campusId, scope.campusIds)),
          );
      case "sessionId":
        return db
          .select({ label: schema.academicSession.label })
          .from(schema.academicSession)
          .where(eq(schema.academicSession.id, id));
      case "snapshotId":
        return db
          .select({ label: schema.readinessSnapshot.label })
          .from(schema.readinessSnapshot)
          .where(eq(schema.readinessSnapshot.id, id));
      case "studentId":
        return db
          .select({ label: schema.student.fullName })
          .from(schema.student)
          .where(
            and(
              eq(schema.student.id, id),
              campusCondition(schema.student.campusId, scope.campusIds),
              overviewFieldVisible(scope, "student", "fullName", sql`${schema.student.id}`),
            ),
          );
      case "jobId":
        return db
          .select({ label: schema.importJob.fileName })
          .from(schema.importJob)
          .where(
            and(
              eq(schema.importJob.id, id),
              campusCondition(schema.importJob.campusId, scope.campusIds),
            ),
          );
      case "actor":
        return db
          .select({ label: schema.user.name })
          .from(schema.user)
          .innerJoin(schema.auditLog, eq(schema.auditLog.actorUserId, schema.user.id))
          .where(
            and(eq(schema.user.id, id), campusCondition(schema.auditLog.campusId, scope.campusIds)),
          )
          .limit(1);
      default:
        return undefined;
    }
  })();
  const [record] = lookup ? await lookup : [];
  return record?.label;
}

async function contextLabels(
  scope: Scope,
  parsed: ParsedExportParams,
  db: Executor,
): Promise<{ scopeLabel: string; filterLabel: string }> {
  const ids = parsed.requestedCampusId ? [parsed.requestedCampusId] : scope.campusIds;
  const campuses =
    ids === "all"
      ? []
      : await db
          .select({ label: schema.campus.name })
          .from(schema.campus)
          .where(inArray(schema.campus.id, [...ids]));
  const filters: string[] = [];
  for (const [key, value] of Object.entries(parsed.filters)) {
    if (value === undefined || value === "" || key === "campusId") continue;
    const values: readonly unknown[] = Array.isArray(value) ? value : [value];
    const labels: string[] = [];
    for (const item of values) {
      if (typeof item === "string" && z.uuid().safeParse(item).success) {
        labels.push((await filterLabel(key, item, scope, db)) ?? item);
      } else
        labels.push(
          typeof item === "string"
            ? key === "q" || /^\d{4}-\d{2}-\d{2}$/.test(item)
              ? item
              : humanize(item)
            : String(item),
        );
    }
    filters.push(`${humanize(key.replace(/Id$/, ""))}: ${labels.join(", ")}`);
  }
  const sortColumn = humanize(parsed.listQuery.sort.key);
  filters.push(
    `Sort: ${sortColumn} (${parsed.listQuery.sort.dir === "asc" ? "ascending" : "descending"})`,
  );
  return {
    scopeLabel: ids === "all" ? "All campuses" : campuses.map((c) => c.label).join(", "),
    filterLabel: filters.join("; "),
  };
}

export async function requestPdfExport(input: {
  viewer: AuthenticatedViewer;
  scope: Scope;
  list: RegisteredExportList;
  parsed: ParsedExportParams;
  columns?: readonly string[];
  db: Executor;
  now?: Date;
}): Promise<typeof schema.exportJob.$inferSelect> {
  const { viewer, scope, list, parsed, db } = input;
  const decision = can(viewer, "exports:list", {});
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  if (
    list
      .exportColumns(scope.audience, input.columns ?? parsed.columns)
      .some((column) => column.sensitive)
  )
    requireFreshAuth(viewer.session, 15);
  const prepared = await list.preparePdf(scope, parsed, input.columns, db);
  const labels = await contextLabels(scope, parsed, db);
  const now = input.now ?? new Date();
  const [job] = await db
    .insert(schema.exportJob)
    .values({
      requestedBy: viewer.userId,
      listKey: list.key,
      filters: { ...parsed.filters },
      scope: {
        campusIds: scope.campusIds === "all" ? "all" : [...scope.campusIds],
        audience: scope.audience,
      },
      columns: prepared.columns.map((c) => c.key),
      rowCount: prepared.rows.length,
      containsSensitive: prepared.containsSensitive,
      createdAt: now,
      expiresAt: new Date(now.getTime() + PDF_TTL_MS),
      document: {
        title: humanize(list.key),
        ...labels,
        generatedAt: formatIstIso(now),
        generatedBy: viewer.name,
        columns: prepared.columns,
        rows: prepared.rows,
      },
    })
    .returning();
  if (!job) throw new Error("PDF export could not be created.");
  const queued = await transactionQueue(db).send(
    "export.pdf",
    { exportId: job.id },
    {
      ...JOB_RETRY_POLICY,
      singletonKey: `export:${job.id}`,
    },
  );
  if (!queued) throw new Error("PDF export could not be queued.");
  return job;
}

export async function getOwnPdfExport(
  viewer: AuthenticatedViewer,
  id: string,
  db: Executor,
  now = new Date(),
  includeFile = false,
): Promise<typeof schema.exportJob.$inferSelect> {
  if (!z.uuid().safeParse(id).success) throw new NotFoundError();
  const [job] = await db
    .select({
      ...getTableColumns(schema.exportJob),
      document: sql<schema.ExportDocumentJson | null>`NULL`,
      file: includeFile ? schema.exportJob.file : sql<Buffer | null>`NULL`,
    })
    .from(schema.exportJob)
    .where(
      and(
        eq(schema.exportJob.id, id),
        eq(schema.exportJob.requestedBy, viewer.userId),
        gt(schema.exportJob.expiresAt, now),
        ne(schema.exportJob.status, "expired"),
      ),
    );
  if (!job) throw new NotFoundError();
  const list = getExportList(job.listKey);
  if (!list || !can(viewer, "exports:list", {}).allowed) throw new NotFoundError();
  try {
    const scope = await scopeFor(viewer, list.module, "read", { db });
    const previous = job.scope;
    if (
      scope.audience !== previous.audience ||
      (scope.campusIds === "all") !== (previous.campusIds === "all") ||
      (scope.campusIds !== "all" &&
        previous.campusIds !== "all" &&
        (scope.campusIds.length !== previous.campusIds.length ||
          previous.campusIds.some((id) => !scope.campusIds.includes(id))))
    )
      throw new NotFoundError();
    if (
      job.columns.some(
        (key) => !list.pdfColumns(scope.audience).some((column) => column.key === key),
      )
    )
      throw new NotFoundError();
  } catch (error: unknown) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError)
      throw new NotFoundError();
    throw error;
  }
  if (includeFile && job.containsSensitive) requireFreshAuth(viewer.session, 15);
  return job;
}

export interface ExportNotice {
  id: string;
  title: string;
  href: string;
}

export async function getExportNotices(
  viewer: AuthenticatedViewer,
  db: Executor,
  now = new Date(),
): Promise<ExportNotice[]> {
  if (!can(viewer, "exports:list", {}).allowed) throw new ForbiddenError();
  const candidates = await db
    .select({ id: schema.exportJob.id, title: schema.exportJob.listKey })
    .from(schema.exportJob)
    .where(
      and(
        eq(schema.exportJob.requestedBy, viewer.userId),
        eq(schema.exportJob.status, "ready"),
        gt(schema.exportJob.rowCount, PDF_PROMPT_ROWS),
        gt(schema.exportJob.expiresAt, now),
      ),
    )
    .orderBy(desc(schema.exportJob.createdAt))
    .limit(5);
  const notices: ExportNotice[] = [];
  for (const item of candidates) {
    try {
      await getOwnPdfExport(viewer, item.id, db, now);
      notices.push({
        id: item.id,
        title: `${humanize(item.title)} PDF is ready`,
        href: `/api/v1/exports/download/${item.id}`,
      });
    } catch (error: unknown) {
      if (!(error instanceof NotFoundError)) throw error;
    }
  }
  return notices;
}
