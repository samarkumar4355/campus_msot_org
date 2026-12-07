import { and, asc, eq } from "drizzle-orm";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import { NotFoundError, type Scope } from "../authz";
import { assertReviewScope } from "./registry";

export async function verificationOptions(scope: Scope, campusId?: string, db: Executor = getDb()) {
  assertReviewScope(scope);
  if (campusId && scope.campusIds !== "all" && !scope.campusIds.includes(campusId))
    throw new NotFoundError();
  const campuses = campusId ? ([campusId] as const) : scope.campusIds;
  const batches = await db
    .select({ id: schema.batch.id, label: schema.batch.label })
    .from(schema.batch)
    .where(campusCondition(schema.batch.campusId, campuses))
    .orderBy(asc(schema.batch.label));
  const sections = await db
    .select({ id: schema.section.id, batchId: schema.section.batchId, label: schema.section.code })
    .from(schema.section)
    .innerJoin(schema.batch, eq(schema.batch.id, schema.section.batchId))
    .where(campusCondition(schema.batch.campusId, campuses))
    .orderBy(asc(schema.section.code));
  const students = await db
    .select({
      id: schema.student.id,
      label: schema.student.fullName,
      rollNo: schema.student.rollNo,
    })
    .from(schema.student)
    .where(and(campusCondition(schema.student.campusId, campuses)))
    .orderBy(asc(schema.student.fullName));
  return { batches, sections, students };
}
