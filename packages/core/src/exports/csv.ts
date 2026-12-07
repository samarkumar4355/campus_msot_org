import { stringify } from "csv-stringify";

export const UTF8_BOM = new Uint8Array([0xef, 0xbb, 0xbf]);
export { MAX_SYNC_EXPORT_ROWS } from "./limits";

const IST_OFFSET_MINUTES = 330; // +05:30 fixed offset (Asia/Kolkata has no DST)
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export type CsvCellInput = string | number | boolean | Date | null | undefined;

/** Format a Date as ISO-8601 in IST (`YYYY-MM-DDTHH:mm:ss+05:30`). */
export function formatIstIso(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  const shifted = new Date(date.getTime() + IST_OFFSET_MINUTES * 60_000);
  return `${shifted.toISOString().slice(0, 19)}+05:30`;
}

/**
 * Prevent spreadsheet formula injection (plan.md §14.2 / AC-EXP-03):
 * values beginning with `=`, `+`, `-`, `@`, tab (`\t`) or CR (`\r`) are prefixed with `'`.
 */
export function escapeCsvFormula(value: string): string {
  return FORMULA_PREFIX_RE.test(value) ? `'${value}` : value;
}

/** Normalise a cell value into a formula-safe string for CSV serialisation. */
export function formatCsvCell(value: CsvCellInput): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return formatIstIso(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  return escapeCsvFormula(value);
}

export interface StreamCsvOptions<Row> {
  readonly columns: readonly {
    readonly key: string;
    readonly header: string;
    readonly value: (row: Row) => CsvCellInput;
  }[];
  readonly rows: readonly Row[];
  readonly includeHumanHeaders?: boolean;
}

/**
 * Create a UTF-8 BOM `ReadableStream<Uint8Array>` backed by `csv-stringify`, quoting any field
 * containing CR/LF line breaks and applying formula-injection escaping on every cell.
 */
export function createCsvStream<Row>(options: StreamCsvOptions<Row>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const { columns, rows, includeHumanHeaders = false } = options;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(UTF8_BOM);

      const stringifier = stringify({
        quoted_match: /[\r\n]/,
      });

      stringifier.on("data", (chunk: Buffer | string) => {
        if (typeof chunk === "string") {
          controller.enqueue(encoder.encode(chunk));
        } else {
          controller.enqueue(new Uint8Array(chunk));
        }
      });

      stringifier.on("end", () => {
        controller.close();
      });

      stringifier.on("error", (error: Error) => {
        controller.error(error);
      });

      // Stable key headers always appear first; optional human headers follow immediately when enabled.
      stringifier.write(columns.map((col) => escapeCsvFormula(col.key)));
      if (includeHumanHeaders) {
        stringifier.write(columns.map((col) => escapeCsvFormula(col.header)));
      }

      for (const row of rows) {
        stringifier.write(columns.map((col) => formatCsvCell(col.value(row))));
      }

      stringifier.end();
    },
  });
}
