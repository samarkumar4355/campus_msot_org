import { getDb, schema, type Executor } from "@campus-msot/db";

import { ForbiddenError, type Scope } from "../authz";
import { assertValidScope } from "../dal";
import { RuleViolationError } from "../dal/rules";
import { parseCsvWithContract } from "./parse";
import {
  IMPORT_CELLS_KEY,
  IMPORT_CONFIRM_WINDOW_MS,
  IMPORT_RETENTION_DAYS,
  type ImportContract,
  type ImportJobSummary,
  type ImportPipelineContext,
  type PlannedImportRow,
} from "./types";

const { importJob, importJobRow } = schema;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RunDryRunImportInput {
  readonly fileName: string;
  readonly bytes: Uint8Array | ArrayBuffer | string;
  readonly campusId?: string | null;
  readonly actorUserId: string;
  readonly now?: Date;
}

export interface DryRunImportResult<
  TPayload extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly job: typeof importJob.$inferSelect;
  readonly rows: readonly (typeof importJobRow.$inferSelect)[];
  readonly plannedRows: readonly PlannedImportRow<TPayload>[];
  readonly summary: ImportJobSummary;
}

function sanitizeImportFileName(raw: string): string {
  const base = raw.split(/[/\\]/).pop()?.trim() ?? "";
  const cleaned = Array.from(base)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join("")
    .slice(0, 255);
  return cleaned.length > 0 ? cleaned : "import.csv";
}

export function assertImporterScope(scope: Scope, requestedCampusId?: string | null): string {
  assertValidScope(scope);
  if (
    scope.audience !== "campus_admin_staff" &&
    scope.audience !== "campus_admin_student" &&
    scope.audience !== "super_admin"
  ) {
    throw new ForbiddenError("Bulk import requires Campus Admin or HQ scope.", "role_forbidden");
  }

  if (scope.campusIds === "all") {
    if (!requestedCampusId || !UUID_RE.test(requestedCampusId)) {
      throw new RuleViolationError(
        "Choose a target campus for this import.",
        "campusId",
        "campus_required",
      );
    }
    return requestedCampusId;
  }

  const assignedCampusId = scope.campusIds[0];
  if (requestedCampusId && requestedCampusId !== assignedCampusId) {
    throw new ForbiddenError(
      "Requested campus does not match assigned campus grant.",
      "campus_scope_mismatch",
    );
  }
  return assignedCampusId;
}

function summarizePlannedRows(
  headers: readonly string[],
  plannedRows: readonly PlannedImportRow[],
): ImportJobSummary {
  let createCount = 0;
  let updateCount = 0;
  let unchangedCount = 0;
  let rejectCount = 0;

  for (const row of plannedRows) {
    if (row.action === "create") createCount++;
    else if (row.action === "update") updateCount++;
    else if (row.action === "unchanged") unchangedCount++;
    else rejectCount++;
  }

  return {
    totalRows: plannedRows.length,
    createCount,
    updateCount,
    unchangedCount,
    rejectCount,
    headers,
  };
}

/**
 * Execute a contract-driven dry-run import:
 * 1. Parse & validate CSV bytes in memory (never storing the raw file).
 * 2. Resolve DB references, match existing rows, and compute per-row diffs/rejections.
 * 3. Persist ONLY `import_job` (30-day `retain_until`, 24h `expires_at`) and `import_job_row` rows.
 */
export async function runDryRunImport<
  TParsed,
  TRefs,
  TExisting,
  TPayload extends Record<string, unknown>,
>(
  scope: Scope,
  contract: ImportContract<TParsed, TRefs, TExisting, TPayload>,
  input: RunDryRunImportInput,
  db: Executor = getDb(),
): Promise<DryRunImportResult<TPayload>> {
  const campusId = assertImporterScope(scope, input.campusId);
  if (!UUID_RE.test(input.actorUserId)) {
    throw new ForbiddenError("A valid authenticated user is required to run an import.");
  }

  const now = input.now ?? new Date();
  const parsed = parseCsvWithContract(input.bytes, contract, {
    assertHeaders: (headers) => contract.assertColumnsAllowed?.(scope, headers),
  });

  const ctx: ImportPipelineContext = {
    scope,
    db,
    campusId,
    actorUserId: input.actorUserId,
    now,
  };

  const refs = await contract.resolveRefs(ctx);
  const existing = await contract.matchExisting(ctx, parsed.rows, refs);
  const plannedRows = await contract.diff(ctx, parsed.rows, refs, existing);
  const summary = summarizePlannedRows(parsed.headers, plannedRows);

  const expiresAt = new Date(now.getTime() + IMPORT_CONFIRM_WINDOW_MS);
  const retainUntil = new Date(now.getTime() + IMPORT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const fileName = sanitizeImportFileName(input.fileName);

  const [job] = await db
    .insert(importJob)
    .values({
      kind: contract.kind,
      context: contract.context ?? {},
      campusId,
      createdBy: input.actorUserId,
      fileName,
      fileSha256: parsed.sha256,
      status: "validated",
      summary,
      expiresAt,
      retainUntil,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  if (!job) {
    throw new Error("Failed to insert import_job row.");
  }

  // The row's parsed cells (column → trimmed value) are kept with the plan so Confirm can
  // re-validate against the current database. They are parsed rows, not the raw file (§14.1.1).
  const cellsByRowNo = new Map(parsed.rows.map((r) => [r.rowNo, r.raw]));

  const insertedRows: (typeof importJobRow.$inferSelect)[] = [];
  const chunkSize = 500;
  for (let offset = 0; offset < plannedRows.length; offset += chunkSize) {
    const chunk = plannedRows.slice(offset, offset + chunkSize);
    const created = await db
      .insert(importJobRow)
      .values(
        chunk.map((row) => ({
          jobId: job.id,
          rowNo: row.rowNo,
          action: row.action,
          targetStudentId: row.targetStudentId,
          errors: [...row.errors],
          parsed: { ...row.parsed, [IMPORT_CELLS_KEY]: cellsByRowNo.get(row.rowNo) ?? {} },
          diff: [...row.diff],
          createdAt: now,
          updatedAt: now,
        })),
      )
      .returning();
    insertedRows.push(...created);
  }

  return {
    job,
    rows: insertedRows,
    plannedRows,
    summary,
  };
}
