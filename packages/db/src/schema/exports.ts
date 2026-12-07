import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps, timestamptz } from "./columns";

export interface ExportDocumentJson {
  title: string;
  scopeLabel: string;
  filterLabel: string;
  generatedAt: string;
  generatedBy: string;
  columns: { key: string; header: string }[];
  rows: string[][];
}

export interface ExportScopeJson {
  campusIds: "all" | string[];
  audience: string;
}

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export const exportJob = pgTable(
  "export_job",
  {
    id: idColumn(),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    listKey: text("list_key").notNull(),
    format: text("format").$type<"csv" | "pdf">().notNull().default("pdf"),
    filters: jsonb("filters").$type<Record<string, unknown>>().notNull(),
    scope: jsonb("scope").$type<ExportScopeJson>().notNull(),
    columns: jsonb("columns").$type<string[]>().notNull(),
    rowCount: integer("row_count").notNull(),
    containsSensitive: boolean("contains_sensitive").notNull(),
    status: text("status")
      .$type<"queued" | "running" | "ready" | "failed" | "expired">()
      .notNull()
      .default("queued"),
    document: jsonb("document").$type<ExportDocumentJson>(),
    file: bytea("file"),
    expiresAt: timestamptz("expires_at").notNull(),
    ...timestamps(),
  },
  (t) => [
    index("export_job_requester_created_idx").on(t.requestedBy, t.createdAt),
    index("export_job_expiry_idx").on(t.expiresAt),
    check("export_job_format_check", sql`${t.format} IN ('csv', 'pdf')`),
    check(
      "export_job_status_check",
      sql`${t.status} IN ('queued','running','ready','failed','expired')`,
    ),
    check("export_job_row_count_check", sql`${t.rowCount} >= 0`),
    check("export_job_expiry_check", sql`${t.expiresAt} > ${t.createdAt}`),
    check("export_job_ready_file_check", sql`(${t.status} = 'ready') = (${t.file} IS NOT NULL)`),
    check(
      "export_job_document_check",
      sql`(${t.status} IN ('queued','running')) = (${t.document} IS NOT NULL)`,
    ),
  ],
);
