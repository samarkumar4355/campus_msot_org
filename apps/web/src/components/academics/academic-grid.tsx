"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type ClipboardEvent, type KeyboardEvent } from "react";

import {
  ACADEMIC_COLUMNS,
  canonicalAcademicValue,
  validateAcademicValues,
  type AcademicContext,
  type AcademicGridRow,
  type AcademicValues,
} from "@campus-msot/core/academics/input";

import { Drawer, Modal } from "@/components/ui/modal";
import { loadAcademicHistory, saveAcademicGrid } from "@/lib/academic-actions";

function auditValue(value: unknown): string {
  return typeof value === "object" && value !== null && "value" in value
    ? typeof value.value === "string" || typeof value.value === "number"
      ? String(value.value)
      : "Not recorded"
    : "Not recorded";
}
interface AcademicGridProps {
  readonly context: AcademicContext;
  readonly rows: readonly AcademicGridRow[];
  /** HQ is view-only: values render as text and nothing can be saved. */
  readonly readOnly?: boolean;
}
type History = Awaited<ReturnType<typeof loadAcademicHistory>>;
export function AcademicGrid({ context, rows, readOnly = false }: AcademicGridProps) {
  const router = useRouter();
  const [base, setBase] = useState<readonly AcademicGridRow[]>(rows);
  const [values, setValues] = useState<readonly AcademicValues[]>(rows.map((r) => r.values));
  const [review, setReview] = useState(false);
  const [message, setMessage] = useState("");
  const [reauth, setReauth] = useState(false);
  const [pending, startTransition] = useTransition();
  const [history, setHistory] = useState<{ name: string; rows: History } | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const reviewTrigger = useRef<HTMLButtonElement>(null);
  const gridRegion = useRef<HTMLDivElement>(null);
  const columns = ACADEMIC_COLUMNS;
  const changed = base.flatMap((row, i) =>
    columns.flatMap(({ key, label }) =>
      canonicalAcademicValue(values[i]?.[key] ?? "") !== row.values[key]
        ? [
            {
              row: i,
              studentId: row.studentId,
              name: row.name,
              label,
              key,
              before: row.values[key] ?? "",
              after: values[i]?.[key] ?? "",
            },
          ]
        : [],
    ),
  );
  const changedRows = new Set(changed.map((c) => c.row));
  const errors = values.map((v, i) => (changedRows.has(i) ? validateAcademicValues(v) : {}));
  const invalid = errors.some((e) => Object.keys(e).length > 0);
  function update(row: number, key: string, value: string) {
    setReview(false);
    setValues((previous) => previous.map((v, i) => (i === row ? { ...v, [key]: value } : v)));
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>, row: number, col: number) {
    const count = columns.length;
    const offset: Record<string, number> = {
      ArrowDown: count,
      ArrowUp: -count,
      ArrowLeft: -1,
      ArrowRight: 1,
      Enter: event.shiftKey ? -count : count,
    };
    const step = offset[event.key];
    if (step === undefined) return;
    const target = row * count + col + step;
    if (target < 0 || target >= base.length * count) return;
    event.preventDefault();
    inputs.current.get(`${Math.floor(target / count)}:${target % count}`)?.focus();
  }
  function paste(event: ClipboardEvent<HTMLInputElement>, row: number, col: number) {
    const text = event.clipboardData.getData("text/plain");
    if (!text.includes("\t") && !/[\r\n]/.test(text)) return;
    event.preventDefault();
    const matrix = text
      .replace(/\r\n?/g, "\n")
      .replace(/\n$/, "")
      .split("\n")
      .map((line) => line.split("\t"));
    if (
      row + matrix.length > base.length ||
      matrix.some((line) => col + line.length > columns.length)
    ) {
      setMessage("Paste exceeds the grid. No cells were changed.");
      return;
    }
    setReview(false);
    setValues((previous) =>
      previous.map((v, i) => {
        const line = matrix[i - row];
        if (!line) return v;
        return {
          ...v,
          ...Object.fromEntries(line.map((cell, j) => [columns[col + j]!.key, cell.trim()])),
        };
      }),
    );
  }
  function save() {
    startTransition(async () => {
      try {
        const result = await saveAcademicGrid({
          context,
          rows: base.flatMap((r, i) =>
            changedRows.has(i)
              ? [{ studentId: r.studentId, before: r.values, values: values[i] }]
              : [],
          ),
        });
        if (!result.ok) {
          setMessage(result.message);
          setReauth(result.reauth);
          setReview(false);
          return;
        }
        const next = base.map((r, i) => ({
          ...r,
          values: Object.fromEntries(
            columns.map(({ key }) => [key, canonicalAcademicValue(values[i]?.[key] ?? "")]),
          ),
        }));
        setBase(next);
        setValues(next.map((r) => r.values));
        setReview(false);
        setMessage(`Saved ${result.changedCells} changed values.`);
        router.refresh();
      } catch {
        setMessage("Save could not be confirmed. Reload the grid before retrying.");
        setReview(false);
      }
    });
  }
  function showHistory(row: AcademicGridRow) {
    startTransition(async () => {
      try {
        setHistory({ name: row.name, rows: await loadAcademicHistory(row.studentId) });
      } catch {
        setMessage("History could not be loaded. Check your access and try again.");
      }
    });
  }
  return (
    <section className="space-y-4 min-w-0" aria-label="SGPA grid">
      {readOnly ? (
        <p>View only. The campus manager of each campus enters SGPA.</p>
      ) : (
        <p>
          Arrow keys, Enter and Tab move between cells. Paste a column of SGPA values from a
          spreadsheet. SGPA is 0 to 10 with up to 2 decimals.
        </p>
      )}
      <p role="status" aria-live="polite">
        {message}
      </p>
      {reauth && (
        <a
          className="underline"
          href="/reauth?next=%2Fadmin%2Facademics"
          target="_blank"
          rel="noreferrer"
        >
          Re-authenticate in a new tab, then review and save again
        </a>
      )}
      <div
        ref={gridRegion}
        className="max-w-full sm:overflow-auto sm:rounded sm:border sm:border-border-subtle"
        tabIndex={0}
        role="region"
        aria-label="Scrollable SGPA table"
      >
        <table className="block w-full border-collapse text-sm sm:table">
          <caption className="sr-only">SGPA for the selected batch and semester</caption>
          <thead className="sr-only sm:not-sr-only">
            <tr>
              <th className="sticky left-0 z-10 bg-surface-raised p-3 text-left">Roll / Name</th>
              {columns.map((c) => (
                <th key={c.key} className="p-3 text-left">
                  {c.label}
                </th>
              ))}
              <th className="p-3">History</th>
            </tr>
          </thead>
          <tbody className="grid gap-3 sm:table-row-group">
            {base.map((row, i) => (
              <tr
                key={row.studentId}
                className="grid rounded-card border border-border-subtle p-3 sm:table-row sm:border-0 sm:p-0"
              >
                <th
                  scope="row"
                  className="bg-surface-raised p-3 text-left break-words sm:sticky sm:left-0 sm:z-10 sm:max-w-40"
                >
                  <span className="block">{row.rollNo}</span>
                  <span className="block font-normal">{row.name}</span>
                </th>
                {columns.map((c, j) => {
                  const error = errors[i]?.[c.key];
                  const dirty =
                    canonicalAcademicValue(values[i]?.[c.key] ?? "") !== row.values[c.key];
                  return (
                    <td key={c.key} className="min-w-0 border-t p-2">
                      <span className="mb-1 block font-medium sm:hidden">{c.label}</span>
                      {readOnly ? (
                        <span>{row.values[c.key] || "Not recorded"}</span>
                      ) : (
                        <>
                          <input
                            ref={(el) => {
                              if (el) inputs.current.set(`${i}:${j}`, el);
                              else inputs.current.delete(`${i}:${j}`);
                            }}
                            className={`w-full rounded border p-2 sm:w-32 ${dirty ? "border-primary bg-surface-sunken" : "border-border-strong"}`}
                            aria-label={`${row.rollNo} ${c.label}`}
                            aria-invalid={!!error}
                            aria-describedby={error ? `error-${i}-${j}` : undefined}
                            value={values[i]?.[c.key] ?? ""}
                            disabled={pending}
                            onChange={(e) => update(i, c.key, e.target.value)}
                            onKeyDown={(e) => navigate(e, i, j)}
                            onPaste={(e) => paste(e, i, j)}
                          />
                          {dirty && <span className="block text-xs">Changed</span>}
                          {error && (
                            <span
                              id={`error-${i}-${j}`}
                              className="block max-w-40 text-xs"
                              role="alert"
                            >
                              {error}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                  );
                })}
                <td className="p-2">
                  <button
                    type="button"
                    className="underline"
                    disabled={pending}
                    onClick={() => showHistory(row)}
                    aria-label={`History for ${row.rollNo}`}
                  >
                    History
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!base.length && <p>No students in this batch.</p>}
      {readOnly ? null : (
        <button
          ref={reviewTrigger}
          type="button"
          className="rounded bg-primary-solid px-4 py-2 text-on-primary disabled:opacity-50"
          disabled={!changed.length || invalid || pending}
          onClick={() => setReview(true)}
        >
          Review changes
        </button>
      )}
      <Modal
        open={review}
        onOpenChange={setReview}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (reviewTrigger.current && !reviewTrigger.current.disabled)
            reviewTrigger.current.focus();
          else gridRegion.current?.focus();
        }}
        title="Review SGPA changes"
        description="Save all changes in one transaction."
        footer={
          <button
            type="button"
            disabled={pending}
            onClick={save}
            className="rounded bg-primary-solid px-4 py-2 text-on-primary"
          >
            {pending ? "Saving…" : "Save changes"}
          </button>
        }
      >
        <ul>
          {changed.map((c) => (
            <li key={`${c.studentId}:${c.key}`} className="py-2">
              {c.name} · {c.label}: {c.before || "Not recorded"} → {c.after || "Clear"}
            </li>
          ))}
        </ul>
      </Modal>
      <Drawer
        open={history !== null}
        onOpenChange={(open) => {
          if (!open) setHistory(null);
        }}
        title={`Academic history${history ? ` · ${history.name}` : ""}`}
      >
        {history?.rows.length === 0 ? (
          <p>No academic changes recorded.</p>
        ) : (
          <ol>
            {history?.rows.map((r) => (
              <li key={r.id} className="border-b py-3">
                <p>
                  {r.action}: {auditValue(r.before)} → {auditValue(r.after)}
                </p>
                <p className="text-sm">
                  {r.editor ?? "Former editor"} · {new Date(r.at).toLocaleString()}
                </p>
                <p className="text-sm">
                  Source:{" "}
                  {typeof r.meta === "object" &&
                  r.meta !== null &&
                  "source" in r.meta &&
                  r.meta.source === "import"
                    ? "import"
                    : "grid"}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Drawer>
    </section>
  );
}
