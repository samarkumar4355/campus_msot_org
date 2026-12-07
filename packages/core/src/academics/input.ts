import { z } from "zod";

/**
 * SGPA is the only academic mark Campus MSOT keeps: one value (0–10, up to 2 decimals) per student
 * per semester. 10th/12th %, CGPA, backlogs, attendance and MST/UT marks are not stored.
 */
export const academicContextSchema = z.strictObject({
  campusId: z.uuid(),
  batchId: z.uuid(),
  semesterNo: z.number().int().min(1).max(12),
  sessionId: z.uuid(),
});
export type AcademicContext = z.infer<typeof academicContextSchema>;
export interface AcademicColumn {
  readonly key: string;
  readonly label: string;
}
export const ACADEMIC_COLUMNS: readonly AcademicColumn[] = [{ key: "sgpa", label: "SGPA" }];
export type AcademicValues = Readonly<Record<string, string>>;
export interface AcademicGridRow {
  readonly studentId: string;
  readonly rollNo: string;
  readonly name: string;
  readonly values: AcademicValues;
}
export const saveAcademicSchema = z
  .strictObject({
    context: academicContextSchema,
    rows: z
      .array(
        z.strictObject({
          studentId: z.uuid(),
          before: z.record(z.string(), z.string()),
          values: z.record(z.string(), z.string()),
        }),
      )
      .min(1)
      .max(5000),
  })
  .superRefine((input, ctx) => {
    const ids = new Set<string>();
    const keys = ACADEMIC_COLUMNS.map((c) => c.key);
    input.rows.forEach((row, index) => {
      if (ids.has(row.studentId))
        ctx.addIssue({ code: "custom", path: ["rows", index], message: "Duplicate student." });
      ids.add(row.studentId);
      for (const values of [row.before, row.values]) {
        if (Object.keys(values).length !== keys.length || keys.some((k) => !(k in values)))
          ctx.addIssue({
            code: "custom",
            path: ["rows", index],
            message: "Unexpected or missing academic columns.",
          });
      }
      for (const [field, message] of Object.entries(validateAcademicValues(row.values)))
        ctx.addIssue({ code: "custom", path: ["rows", index, "values", field], message });
    });
  });
export type SaveAcademicInput = z.infer<typeof saveAcademicSchema>;
export function validateAcademicValues(values: AcademicValues): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const { key, label } of ACADEMIC_COLUMNS) {
    const value = values[key] ?? "";
    if (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) > 10)
      errors[key] = `${label}: enter 0 to 10 (up to 2 decimals).`;
  }
  return errors;
}
export function canonicalAcademicValue(value: string): string {
  return value === "" ? value : String(Number(value));
}
