import type { Scope } from "../authz";
import type { Executor } from "@campus-msot/db";
import type { z } from "zod";

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 5_000;
export const IMPORT_CONFIRM_WINDOW_MS = 24 * 60 * 60 * 1000;
export const IMPORT_RETENTION_DAYS = 30;
export const CLEAR_TOKEN = "__CLEAR__" as const;
/** Key under `import_job_row.parsed` that holds the row's parsed CSV cells (for re-validation). */
export const IMPORT_CELLS_KEY = "cells" as const;
/** Bulk activation emails sent per run (plan.md §14.1.2; Phase 11 moves this to the worker). */
export const IMPORT_ACTIVATION_BATCH_LIMIT = 500;

export type ImportKind = "students" | "academics" | "assessments";
export type ImportJobStatus =
  "validated" | "confirmed" | "applied" | "failed" | "expired" | "cancelled";
export type ImportRowAction = "create" | "update" | "unchanged" | "reject";

export interface ImportRowError {
  readonly field?: string;
  readonly code: string;
  readonly message: string;
}

export interface ImportFieldDiff {
  readonly field: string;
  readonly label: string;
  readonly kind: "set" | "change" | "clear";
  readonly before: string | null;
  readonly after: string | null;
}

export interface ImportJobSummary {
  readonly totalRows: number;
  readonly createCount: number;
  readonly updateCount: number;
  readonly unchangedCount: number;
  readonly rejectCount: number;
  readonly headers: readonly string[];
}

export type ImportFieldCell<T> =
  | { readonly kind: "empty" }
  | { readonly kind: "clear" }
  | { readonly kind: "set"; readonly value: T };

export interface ImportPipelineContext {
  readonly scope: Scope;
  readonly db: Executor;
  readonly campusId: string;
  readonly actorUserId: string;
  readonly now: Date;
}

export interface ValidatedCsvRow<TParsed> {
  readonly rowNo: number;
  readonly raw: Readonly<Record<string, string>>;
  readonly parsed: TParsed | null;
  readonly errors: readonly ImportRowError[];
}

export interface PlannedImportRow<
  TPayload extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly rowNo: number;
  readonly action: ImportRowAction;
  readonly targetStudentId: string | null;
  readonly errors: readonly ImportRowError[];
  readonly parsed: TPayload;
  readonly diff: readonly ImportFieldDiff[];
}

export interface ImportContract<
  TParsed,
  TRefs,
  TExisting,
  TPayload extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly kind: ImportKind;
  readonly context?: Readonly<Record<string, unknown>>;
  readonly rejectInvalidRows?: boolean;
  readonly headerSchema: z.ZodType<readonly string[]>;
  readonly rowSchema: z.ZodType<TParsed>;
  /**
   * Optional uploader-specific column policy (plan.md §14.1.1 step 2): columns this uploader may not
   * use reject the whole file before any row is processed. Throw `ImportFileRejectionError`.
   */
  readonly assertColumnsAllowed?: (scope: Scope, headers: readonly string[]) => void;
  readonly resolveRefs: (ctx: ImportPipelineContext) => Promise<TRefs>;
  readonly matchExisting: (
    ctx: ImportPipelineContext,
    rows: readonly ValidatedCsvRow<TParsed>[],
    refs: TRefs,
  ) => Promise<TExisting>;
  readonly diff: (
    ctx: ImportPipelineContext,
    rows: readonly ValidatedCsvRow<TParsed>[],
    refs: TRefs,
    existing: TExisting,
  ) => Promise<readonly PlannedImportRow<TPayload>[]> | readonly PlannedImportRow<TPayload>[];
  /**
   * Apply re-validated `create` / `update` rows (Prompt 9.3). Runs inside one savepoint: throwing
   * rolls back every row. Report progress through `hooks.afterRow`.
   */
  readonly apply?: (
    ctx: ImportPipelineContext,
    rows: readonly PlannedImportRow<TPayload>[],
    hooks: ImportApplyHooks,
  ) => Promise<ImportApplyResult>;
}

/** Test seam for the all-or-nothing proof: called after each row is applied inside the savepoint. */
export interface ImportApplyHooks {
  readonly beforeRow?: (rowNo: number) => void | Promise<void>;
  readonly afterRow?: (rowNo: number) => void | Promise<void>;
}

export interface ImportApplyResult {
  /** rowNo → id of the record a `create` row produced (stored as `import_job_row.target_student_id`). */
  readonly createdByRowNo: ReadonlyMap<number, string>;
  readonly appliedRows: number;
}

export class ImportFileRejectionError extends Error {
  override name = "ImportFileRejectionError";
  readonly status = 422;

  constructor(
    readonly code: string,
    message: string,
    readonly details: readonly string[] = [],
  ) {
    super(message);
  }
}
