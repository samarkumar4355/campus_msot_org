import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import {
  allowedKeysFor,
  ForbiddenError,
  NotFoundError,
  project,
  type FieldOverrides,
  type Scope,
} from "../authz";
import { assertValidScope } from "../dal";
import { getSetting } from "../settings";

export interface AcademicRecordView {
  /** SGPA per semester: the only academic mark kept. */
  readonly semesters?: readonly Partial<
    Pick<typeof schema.semesterResult.$inferSelect, "semesterNo" | "sgpa" | "publishedOn">
  >[];
}

/** Scope and projection apply before this DTO can reach a page or a client component. */
export async function getAcademicRecord(
  scope: Scope,
  studentId: string,
  db: Executor = getDb(),
  overrides?: FieldOverrides,
): Promise<AcademicRecordView | null> {
  assertValidScope(scope);
  if (
    !["self", "super_admin", "campus_admin_staff", "campus_admin_student"].includes(scope.audience)
  )
    throw new ForbiddenError();
  if (
    !z.uuid().safeParse(studentId).success ||
    (scope.audience === "self" && scope.ownStudentId !== studentId)
  )
    throw new NotFoundError();
  const [student] = await db
    .select({ id: schema.student.id })
    .from(schema.student)
    .where(
      and(
        eq(schema.student.id, studentId),
        campusCondition(schema.student.campusId, scope.campusIds),
      ),
    );
  if (!student) throw new NotFoundError();
  const effectiveOverrides: FieldOverrides = {
    ...overrides,
    hqAudiences: overrides?.hqAudiences ?? (await getSetting(db, "privacy.fieldAudience")),
  };
  const semesters = allowedKeysFor("semester_result", scope.audience, effectiveOverrides).length
    ? (
        await db
          .select({
            semesterNo: schema.semesterResult.semesterNo,
            sgpa: schema.semesterResult.sgpa,
            publishedOn: schema.semesterResult.publishedOn,
          })
          .from(schema.semesterResult)
          .where(eq(schema.semesterResult.studentId, studentId))
          .orderBy(asc(schema.semesterResult.semesterNo))
      ).map((row) => project(row, "semester_result", scope.audience, effectiveOverrides))
    : undefined;
  if (!semesters) return null;
  return { semesters };
}
