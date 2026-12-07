import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import { ForbiddenError, NotFoundError, type Scope } from "../authz";
import { assertValidScope } from "../dal";
import { defineList, type ListQuery } from "../list";
import { scoringConfigSchema } from "./config";
import { projectStudentScore, type StudentScoreView } from "./student-read";

import type { ReadinessCategory } from "./types";

const categorySchema = z.enum(["Ready", "Almost", "Needs Work"]);
const missingSchema = z.object({
  areas: z.record(z.string(), z.object({ missingReasons: z.array(z.string()) })),
});

export const READINESS_FILTERS = {
  campusId: z.uuid(),
  batchId: z.uuid(),
  category: categorySchema,
};
export const READINESS_LIST = defineList({
  sortKeys: ["score", "name", "batch"] as const,
  defaultSort: { key: "score", dir: "asc" },
  filters: READINESS_FILTERS,
});
export type ReadinessListQuery = ListQuery<"score" | "name" | "batch", typeof READINESS_FILTERS>;

export interface ReadinessListRow {
  readonly studentId: string;
  readonly name: string;
  readonly rollNo: string;
  readonly campusId: string;
  readonly campusName: string;
  readonly batchId: string;
  readonly batchLabel: string;
  readonly total: number | null;
  readonly category: ReadinessCategory | null;
  readonly batchRank: number | null;
  readonly batchSize: number | null;
  readonly campusRank: number | null;
  readonly campusSize: number | null;
  readonly missingInputs: readonly string[];
  readonly msotRank?: number | null;
  readonly msotSize?: number | null;
}

export function assertStaffReadinessScope(scope: Scope): void {
  assertValidScope(scope);
  if (
    scope.audience !== "campus_admin_student" &&
    scope.audience !== "campus_admin_staff" &&
    scope.audience !== "super_admin"
  ) {
    throw new ForbiddenError("Staff readiness access required.", "role_forbidden");
  }
}

function missingInputs(explanation: unknown): readonly string[] {
  if (explanation === null) return ["Readiness score not computed"];
  const parsed = missingSchema.parse(explanation);
  return [...new Set(Object.values(parsed.areas).flatMap((area) => area.missingReasons))];
}

export async function listReadinessRows(
  scope: Scope,
  query: ReadinessListQuery,
  db: Executor = getDb(),
): Promise<readonly ReadinessListRow[]> {
  assertStaffReadinessScope(scope);
  const conditions = [
    eq(schema.student.status, "active"),
    eq(schema.enrolment.isActive, true),
    campusCondition(schema.student.campusId, scope.campusIds),
  ];
  if (query.filters.campusId) conditions.push(eq(schema.student.campusId, query.filters.campusId));
  if (query.filters.batchId) conditions.push(eq(schema.enrolment.batchId, query.filters.batchId));
  if (query.filters.category)
    conditions.push(eq(schema.readinessScoreCurrent.category, query.filters.category));
  const records = await db
    .select({
      studentId: schema.student.id,
      name: schema.student.fullName,
      rollNo: schema.student.rollNo,
      campusId: schema.student.campusId,
      campusName: schema.campus.name,
      batchId: schema.batch.id,
      batchLabel: schema.batch.label,
      total: schema.readinessScoreCurrent.total,
      category: schema.readinessScoreCurrent.category,
      batchRank: schema.readinessScoreCurrent.batchRank,
      batchSize: schema.readinessScoreCurrent.batchSize,
      campusRank: schema.readinessScoreCurrent.campusRank,
      campusSize: schema.readinessScoreCurrent.campusSize,
      msotRank: schema.readinessScoreCurrent.msotRank,
      msotSize: schema.readinessScoreCurrent.msotSize,
      explanation: schema.readinessScoreCurrent.explanation,
    })
    .from(schema.student)
    .innerJoin(
      schema.enrolment,
      and(eq(schema.enrolment.studentId, schema.student.id), eq(schema.enrolment.isActive, true)),
    )
    .innerJoin(schema.batch, eq(schema.batch.id, schema.enrolment.batchId))
    .innerJoin(schema.campus, eq(schema.campus.id, schema.student.campusId))
    .leftJoin(
      schema.readinessScoreCurrent,
      eq(schema.readinessScoreCurrent.studentId, schema.student.id),
    )
    .where(and(...conditions));
  const rows: ReadinessListRow[] = records.map((record) => {
    const common = {
      studentId: record.studentId,
      name: record.name,
      rollNo: record.rollNo,
      campusId: record.campusId,
      campusName: record.campusName,
      batchId: record.batchId,
      batchLabel: record.batchLabel,
      total: record.total === null ? null : Number(record.total),
      category: record.category === null ? null : categorySchema.parse(record.category),
      batchRank: record.batchRank,
      batchSize: record.batchSize,
      campusRank: record.campusRank,
      campusSize: record.campusSize,
      missingInputs: missingInputs(record.explanation),
    };
    return scope.audience === "super_admin"
      ? { ...common, msotRank: record.msotRank, msotSize: record.msotSize }
      : common;
  });
  return rows.sort((a, b) => {
    const left =
      query.sort.key === "score" ? a.total : query.sort.key === "name" ? a.name : a.batchLabel;
    const right =
      query.sort.key === "score" ? b.total : query.sort.key === "name" ? b.name : b.batchLabel;
    if (left === null) return 1;
    if (right === null) return -1;
    const compared =
      typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left).localeCompare(String(right));
    return (query.sort.dir === "asc" ? 1 : -1) * compared;
  });
}

export interface StaffReadinessDetail {
  readonly score: StudentScoreView | null;
  readonly campusRank: number | null;
  readonly campusSize: number | null;
  readonly msotRank?: number | null;
  readonly msotSize?: number | null;
}

export async function getStaffStudentReadiness(
  scope: Scope,
  studentId: string,
  db: Executor = getDb(),
): Promise<StaffReadinessDetail> {
  assertStaffReadinessScope(scope);
  const [record] = await db
    .select({
      studentId: schema.student.id,
      score: schema.readinessScoreCurrent,
      config: schema.scoringConfigVersion.config,
    })
    .from(schema.student)
    .leftJoin(
      schema.readinessScoreCurrent,
      eq(schema.readinessScoreCurrent.studentId, schema.student.id),
    )
    .leftJoin(
      schema.scoringConfigVersion,
      eq(schema.scoringConfigVersion.id, schema.readinessScoreCurrent.configVersionId),
    )
    .where(
      and(
        eq(schema.student.id, studentId),
        campusCondition(schema.student.campusId, scope.campusIds),
      ),
    )
    .limit(1);
  if (!record) throw new NotFoundError("Student not found.");
  if (!record.score) return { score: null, campusRank: null, campusSize: null };
  if (!record.config) throw new Error("Scoring configuration is missing.");
  const weights = scoringConfigSchema.parse(record.config).weights;
  const common = {
    score: projectStudentScore(record.score, weights, null, {}),
    campusRank: record.score.campusRank,
    campusSize: record.score.campusSize,
  };
  return scope.audience === "super_admin"
    ? { ...common, msotRank: record.score.msotRank, msotSize: record.score.msotSize }
    : common;
}
