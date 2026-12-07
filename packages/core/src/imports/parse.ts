import { createHash } from "node:crypto";

import { CsvError, parse } from "csv-parse/sync";

import {
  ImportFileRejectionError,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  type ImportRowError,
  type ValidatedCsvRow,
} from "./types";

import type { z } from "zod";

export interface DecodedImportFile {
  readonly sha256: string;
  readonly byteLength: number;
  readonly text: string;
}

export interface ParsedCsvResult<TParsed> {
  readonly sha256: string;
  readonly byteLength: number;
  readonly headers: readonly string[];
  readonly rows: readonly ValidatedCsvRow<TParsed>[];
}

function toUint8Array(input: Uint8Array | ArrayBuffer | string): Uint8Array {
  if (typeof input === "string") {
    return new TextEncoder().encode(input);
  }
  if (input instanceof Uint8Array) {
    return input;
  }
  return new Uint8Array(input);
}

/**
 * Decode an uploaded CSV buffer strictly as UTF-8, rejecting >2 MB or non-UTF-8 inputs,
 * stripping an optional UTF-8 BOM, and normalising CR/CRLF line endings to LF.
 */
export function decodeImportFile(input: Uint8Array | ArrayBuffer | string): DecodedImportFile {
  const bytes = toUint8Array(input);
  if (bytes.byteLength === 0) {
    throw new ImportFileRejectionError(
      "empty_file",
      "The uploaded CSV file is empty. Upload a UTF-8 CSV with a header row and at least one student row.",
    );
  }
  if (bytes.byteLength > MAX_IMPORT_BYTES) {
    throw new ImportFileRejectionError(
      "file_too_large",
      `CSV file exceeds the ${(MAX_IMPORT_BYTES / (1024 * 1024)).toFixed(0)} MB limit. Split the file into smaller batches and try again.`,
    );
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");

  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new ImportFileRejectionError(
      "invalid_encoding",
      "The file is not valid UTF-8. Re-export or save it as 'CSV UTF-8 (Comma delimited)' and try again.",
    );
  }

  if (decoded.includes("\u0000")) {
    throw new ImportFileRejectionError(
      "invalid_encoding",
      "The file contains binary or null bytes and cannot be parsed as UTF-8 CSV. Save it as 'CSV UTF-8 (Comma delimited)' and try again.",
    );
  }

  const withoutBom = decoded.startsWith("\uFEFF") ? decoded.slice(1) : decoded;
  const text = withoutBom.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  return {
    sha256,
    byteLength: bytes.byteLength,
    text,
  };
}

function formatCsvParseError(error: unknown): ImportFileRejectionError {
  if (error instanceof CsvError) {
    const lineInfo = typeof error.lines === "number" ? ` near line ${error.lines}` : "";
    if (error.code === "CSV_RECORD_INCONSISTENT_FIELDS_LENGTH") {
      return new ImportFileRejectionError(
        "csv_inconsistent_columns",
        `Malformed CSV${lineInfo}: the number of cells does not match the header row. Check that line for an extra comma, a missing cell or an unclosed quote.`,
      );
    }
    return new ImportFileRejectionError(
      "csv_parse_error",
      `Malformed CSV${lineInfo}: ${error.message}. Check that line for unbalanced quotes, then save as 'CSV UTF-8 (Comma delimited)' and upload again.`,
    );
  }
  return new ImportFileRejectionError(
    "csv_parse_error",
    "The file could not be read as CSV. Save it as 'CSV UTF-8 (Comma delimited)' and upload it again.",
  );
}

/**
 * Parse a UTF-8 CSV strictly with `csv-parse`, validate headers against `contract.headerSchema`,
 * and validate every data row against `contract.rowSchema` without short-circuiting row errors.
 */
export function parseCsvWithContract<TParsed>(
  input: Uint8Array | ArrayBuffer | string,
  contract: {
    readonly headerSchema: z.ZodType<readonly string[]>;
    readonly rowSchema: z.ZodType<TParsed>;
  },
  options: { readonly assertHeaders?: (headers: readonly string[]) => void } = {},
): ParsedCsvResult<TParsed> {
  const { sha256, byteLength, text } = decodeImportFile(input);

  let records: string[][];
  try {
    records = parse(text, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: false,
    });
  } catch (error) {
    throw formatCsvParseError(error);
  }

  if (records.length === 0) {
    throw new ImportFileRejectionError(
      "empty_file",
      "The uploaded CSV file has no header row. Include column headers on the first line.",
    );
  }

  const [rawHeaderRow, ...dataRows] = records;
  const headers = (rawHeaderRow ?? []).map((cell) => cell.trim().toLowerCase());

  options.assertHeaders?.(headers);
  const headerParsed = contract.headerSchema.safeParse(headers);
  if (!headerParsed.success) {
    const messages = Array.from(new Set(headerParsed.error.issues.map((i) => i.message)));
    throw new ImportFileRejectionError(
      "header_invalid",
      messages[0] ?? "CSV header validation failed.",
      messages,
    );
  }

  if (dataRows.length === 0) {
    throw new ImportFileRejectionError(
      "no_data_rows",
      "The CSV contains only a header row. Add at least one data row to preview.",
    );
  }
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new ImportFileRejectionError(
      "too_many_rows",
      `CSV has ${dataRows.length} rows, which exceeds the ${MAX_IMPORT_ROWS.toLocaleString("en-US")} row limit per import. Split it into smaller files and upload each one.`,
    );
  }

  const normalizedHeaders = headerParsed.data;
  const rows: ValidatedCsvRow<TParsed>[] = dataRows.map((cells, idx) => {
    const rowNo = idx + 1;
    const raw: Record<string, string> = {};
    for (let colIdx = 0; colIdx < normalizedHeaders.length; colIdx++) {
      const col = normalizedHeaders[colIdx]!;
      raw[col] = (cells[colIdx] ?? "").trim();
    }

    const rowResult = contract.rowSchema.safeParse(raw);
    if (!rowResult.success) {
      const errors: ImportRowError[] = rowResult.error.issues.map((issue) => {
        const field = typeof issue.path[0] === "string" ? issue.path[0] : undefined;
        return {
          ...(field ? { field } : {}),
          code: "row_schema_invalid",
          message: issue.message,
        };
      });
      return { rowNo, raw, parsed: null, errors };
    }

    return {
      rowNo,
      raw,
      parsed: rowResult.data,
      errors: [],
    };
  });

  return {
    sha256,
    byteLength,
    headers: normalizedHeaders,
    rows,
  };
}
