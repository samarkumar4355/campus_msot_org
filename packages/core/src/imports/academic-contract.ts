import { z } from "zod";

import { applyAcademicChanges, assertAcademicManagerScope, getAcademicGrid } from "../academics";
import {
  ACADEMIC_COLUMNS,
  academicContextSchema,
  canonicalAcademicValue,
  validateAcademicValues,
  type AcademicContext,
  type AcademicValues,
  type AcademicGridRow,
} from "../academics/input";
import { normalizeRollNo } from "../auth";
import {
  CLEAR_TOKEN,
  ImportFileRejectionError,
  type ImportContract,
  type ImportFieldDiff,
} from "./types";

/** SGPA is the only academic mark: one CSV shape, `roll_no, semester_no, sgpa`. */
export const ACADEMIC_CSV_COLUMNS = ["roll_no", "semester_no", "sgpa"] as const;
export const academicImportOptionsSchema = z.strictObject({
  batchId: z.uuid(),
  sessionId: z.uuid(),
});
export type AcademicImportOptions = z.infer<typeof academicImportOptionsSchema>;
export interface AcademicImportPlan extends Record<string, unknown> {
  readonly rollNo: string;
  readonly context: AcademicContext;
  readonly before: AcademicValues;
  readonly values: AcademicValues;
}
export function academicCsvValues(
  raw: Readonly<Record<string, string>>,
  before: AcademicValues,
): Record<string, string> {
  const map: Readonly<Record<string, string>> = { sgpa: "sgpa" };
  return {
    ...before,
    ...Object.fromEntries(
      Object.entries(map).flatMap(([csv, key]) => {
        const value = raw[csv];
        return value === undefined || value === ""
          ? []
          : [[key, value === CLEAR_TOKEN ? "" : value]];
      }),
    ),
  };
}
export function academicDiff(before: AcademicValues, values: AcademicValues): ImportFieldDiff[] {
  return ACADEMIC_COLUMNS.flatMap(({ key, label }) => {
    const value = canonicalAcademicValue(values[key] ?? "");
    return value === (before[key] ?? "")
      ? []
      : [
          {
            field: key,
            label,
            kind: value === "" ? ("clear" as const) : ("change" as const),
            before: before[key] || null,
            after: value || null,
          },
        ];
  });
}
export function createAcademicImportContract(
  rawOptions: unknown,
): ImportContract<Record<string, string>, null, null, AcademicImportPlan> {
  const options = academicImportOptionsSchema.parse(rawOptions);
  const columns: readonly string[] = ACADEMIC_CSV_COLUMNS;
  return {
    kind: "academics",
    context: { ...options },
    rejectInvalidRows: true,
    headerSchema: z.array(z.string()).superRefine((headers, ctx) => {
      if (new Set(headers).size !== headers.length)
        ctx.addIssue({ code: "custom", message: "Duplicate CSV headers." });
      for (const column of columns)
        if (!headers.includes(column))
          ctx.addIssue({ code: "custom", message: `Missing required column: ${column}.` });
      for (const column of headers)
        if (!columns.includes(column))
          ctx.addIssue({ code: "custom", message: `Unknown column: ${column}.` });
    }),
    rowSchema: z
      .record(z.string(), z.string())
      .refine(
        (row) =>
          normalizeRollNo(row.roll_no ?? "").length > 0 && (row.roll_no ?? "") !== CLEAR_TOKEN,
        { message: "roll_no is required." },
      ),
    assertColumnsAllowed: (scope) => assertAcademicManagerScope(scope),
    resolveRefs: (ctx) => {
      assertAcademicManagerScope(ctx.scope);
      return Promise.resolve(null);
    },
    matchExisting: () => Promise.resolve(null),
    diff: async (ctx, rows) => {
      const cache = new Map<string, Promise<AcademicGridRow[]>>();
      const identity = (raw: Readonly<Record<string, string>>) =>
        JSON.stringify([normalizeRollNo(raw.roll_no ?? ""), Number(raw.semester_no)]);
      const counts = new Map<string, number>();
      for (const row of rows)
        counts.set(identity(row.raw), (counts.get(identity(row.raw)) ?? 0) + 1);
      const planned = [];
      for (const row of rows) {
        const rollNo = normalizeRollNo(row.raw.roll_no ?? "");
        const contextResult = academicContextSchema.safeParse({
          campusId: ctx.campusId,
          batchId: options.batchId,
          sessionId: options.sessionId,
          semesterNo: Number(row.raw.semester_no),
        });
        const errors = [...row.errors];
        if ((counts.get(identity(row.raw)) ?? 0) > 1)
          errors.push({ code: "duplicate", message: "Duplicate academic identity in this file." });
        if (!contextResult.success)
          errors.push(
            ...contextResult.error.issues.map((i) => ({
              code: "invalid_context",
              field: i.path.join("."),
              message: i.message,
            })),
          );
        const context = contextResult.success
          ? contextResult.data
          : {
              campusId: ctx.campusId,
              batchId: options.batchId,
              sessionId: options.sessionId,
              semesterNo: 1,
            };
        let target: AcademicGridRow | undefined;
        if (!errors.length) {
          const key = JSON.stringify(context);
          let query = cache.get(key);
          if (!query) {
            query = getAcademicGrid(ctx.scope, context, ctx.db);
            cache.set(key, query);
          }
          try {
            target = (await query).find((r) => normalizeRollNo(r.rollNo) === rollNo);
          } catch (error) {
            if (
              error instanceof Error &&
              "status" in error &&
              (error.status === 422 || error.status === 404)
            )
              errors.push({ code: "invalid_reference", message: error.message });
            else throw error;
          }
          if (!target && !errors.length)
            errors.push({
              code: "student_not_in_batch",
              message: `${rollNo} is not in the selected campus and batch.`,
            });
        }
        const before = target?.values ?? {};
        const values = academicCsvValues(row.raw, before);
        if (!errors.length)
          errors.push(
            ...Object.entries(validateAcademicValues(values)).map(([field, message]) => ({
              code: "invalid_academic_value",
              field,
              message,
            })),
          );
        const diff = errors.length ? [] : academicDiff(before, values);
        planned.push({
          rowNo: row.rowNo,
          action: errors.length
            ? ("reject" as const)
            : diff.length
              ? ("update" as const)
              : ("unchanged" as const),
          targetStudentId: target?.studentId ?? null,
          errors,
          parsed: { rollNo, context, before, values },
          diff,
        });
      }
      return planned;
    },
    apply: async (ctx, rows, hooks) => {
      assertAcademicManagerScope(ctx.scope);
      for (const row of [...rows].sort((a, b) =>
        (a.targetStudentId ?? "").localeCompare(b.targetStudentId ?? ""),
      )) {
        await hooks.beforeRow?.(row.rowNo);
        if (!row.targetStudentId)
          throw new ImportFileRejectionError(
            "missing_student",
            "Academic imports cannot create students.",
          );
        await applyAcademicChanges(
          ctx.scope,
          {
            context: row.parsed.context,
            rows: [
              {
                studentId: row.targetStudentId,
                before: row.parsed.before,
                values: row.parsed.values,
              },
            ],
          },
          ctx.actorUserId,
          "import",
          ctx.db,
        );
        await hooks.afterRow?.(row.rowNo);
      }
      return { createdByRowNo: new Map<number, string>(), appliedRows: rows.length };
    },
  };
}
