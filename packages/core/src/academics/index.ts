import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { getDb, schema, type Executor } from "@campus-msot/db";

import { writeAudit } from "../audit";
import { requireFreshAuth } from "../auth";
import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
  type Scope,
} from "../authz";
import { assertValidScope } from "../dal";
import { enqueueStudentRecompute } from "../scoring/recompute";
import {
  ACADEMIC_COLUMNS,
  academicContextSchema,
  canonicalAcademicValue,
  saveAcademicSchema,
  type AcademicContext,
  type AcademicGridRow,
  type AcademicValues,
} from "./input";

export * from "./input";
export * from "./read";

export interface AcademicChangeEvent {
  readonly studentIds: readonly string[];
  readonly source: "grid" | "import";
}
export interface AcademicSaveResult {
  readonly changedCells: number;
  readonly change: AcademicChangeEvent;
}
const ACADEMIC_MANAGER_AUDIENCES: readonly string[] = [
  "campus_admin_staff",
  "campus_admin_student",
];

/** SGPA is entered by the campus manager (Tech Club president) for their own campus only. */
export function assertAcademicManagerScope(scope: Scope): void {
  assertValidScope(scope);
  if (!ACADEMIC_MANAGER_AUDIENCES.includes(scope.audience))
    throw new ForbiddenError("SGPA is entered by the campus manager of each campus.");
}
/** HQ and campus managers may view the SGPA grid; HQ is view-only. */
export function assertAcademicReadScope(scope: Scope): void {
  assertValidScope(scope);
  if (scope.audience !== "super_admin" && !ACADEMIC_MANAGER_AUDIENCES.includes(scope.audience))
    throw new ForbiddenError("The SGPA grid is for campus managers and HQ.");
}
function assertCampusInScope(scope: Scope, campusId: string): void {
  if (scope.campusIds !== "all" && !scope.campusIds.includes(campusId))
    throw new NotFoundError("Batch or academic session not found.");
}
export async function getAcademicOptions(scope: Scope, db: Executor = getDb()) {
  assertAcademicReadScope(scope);
  const inScope = (campusId: string) =>
    scope.campusIds === "all" || scope.campusIds.includes(campusId);
  const [campuses, batches, sessions] = await Promise.all([
    db
      .select({ id: schema.campus.id, name: schema.campus.name })
      .from(schema.campus)
      .where(eq(schema.campus.status, "active"))
      .orderBy(asc(schema.campus.name)),
    db
      .select({ id: schema.batch.id, name: schema.batch.label, campusId: schema.batch.campusId })
      .from(schema.batch)
      .orderBy(asc(schema.batch.label)),
    db
      .select({ id: schema.academicSession.id, name: schema.academicSession.label })
      .from(schema.academicSession)
      .orderBy(desc(schema.academicSession.startsOn)),
  ]);
  return {
    campuses: campuses.filter((campus) => inScope(campus.id)),
    batches: batches.filter((batch) => inScope(batch.campusId)),
    sessions,
  };
}
async function academicRecords(
  context: AcademicContext,
  ids: string[],
  db: Executor,
): Promise<Map<string, AcademicValues>> {
  if (!ids.length) return new Map();
  const rows = await db
    .select()
    .from(schema.semesterResult)
    .where(
      and(
        inArray(schema.semesterResult.studentId, ids),
        eq(schema.semesterResult.semesterNo, context.semesterNo),
      ),
    );
  if (rows.some((r) => r.sessionId !== context.sessionId))
    throw new ValidationError(
      "This semester already has results in another session. Select that session.",
    );
  return new Map(rows.map((r) => [r.studentId, { sgpa: r.sgpa }]));
}
export async function getAcademicGrid(
  scope: Scope,
  rawContext: AcademicContext,
  db: Executor = getDb(),
): Promise<AcademicGridRow[]> {
  assertAcademicReadScope(scope);
  const context = academicContextSchema.parse(rawContext);
  assertCampusInScope(scope, context.campusId);
  const [batch] = await db
    .select({ id: schema.batch.id })
    .from(schema.batch)
    .where(and(eq(schema.batch.id, context.batchId), eq(schema.batch.campusId, context.campusId)));
  const [session] = await db
    .select({ id: schema.academicSession.id })
    .from(schema.academicSession)
    .where(eq(schema.academicSession.id, context.sessionId));
  if (!batch || !session) throw new NotFoundError("Batch or academic session not found.");
  const rows = await db
    .select({
      studentId: schema.student.id,
      rollNo: schema.student.rollNo,
      name: schema.student.fullName,
    })
    .from(schema.student)
    .innerJoin(
      schema.enrolment,
      and(
        eq(schema.enrolment.studentId, schema.student.id),
        eq(schema.enrolment.isActive, true),
        eq(schema.enrolment.batchId, context.batchId),
      ),
    )
    .where(eq(schema.student.campusId, context.campusId))
    .orderBy(asc(schema.student.rollNo));
  const values = await academicRecords(
    context,
    rows.map((r) => r.studentId),
    db,
  );
  return rows.map((r) => ({
    ...r,
    values: Object.fromEntries(
      ACADEMIC_COLUMNS.map(({ key }) => [
        key,
        canonicalAcademicValue(values.get(r.studentId)?.[key] ?? ""),
      ]),
    ),
  }));
}
export async function getAcademicHistory(scope: Scope, studentId: string, db: Executor = getDb()) {
  assertAcademicReadScope(scope);
  const [target] = await db
    .select({ campusId: schema.student.campusId })
    .from(schema.student)
    .where(eq(schema.student.id, studentId));
  if (!target) throw new NotFoundError("Student not found.");
  assertCampusInScope(scope, target.campusId);
  return db
    .select({
      id: schema.auditLog.id,
      action: schema.auditLog.action,
      before: schema.auditLog.before,
      after: schema.auditLog.after,
      meta: schema.auditLog.meta,
      at: schema.auditLog.at,
      editor: schema.user.name,
    })
    .from(schema.auditLog)
    .leftJoin(schema.user, eq(schema.user.id, schema.auditLog.actorUserId))
    .where(
      and(eq(schema.auditLog.entityType, "academic_cell"), eq(schema.auditLog.entityId, studentId)),
    )
    .orderBy(desc(schema.auditLog.at));
}
export const saveAcademicGridAction = action<typeof saveAcademicSchema, Scope, AcademicSaveResult>(
  {
    key: "academic.grid.save",
    module: "academics",
    policy: async (viewer, _input, ctx) => {
      if (!viewer.authenticated) throw new UnauthenticatedError();
      const decision = can(viewer, "academics:mutate", {});
      if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
      requireFreshAuth(viewer.session, 15);
      return ctx.scopeFor("academics", "write");
    },
    audit: {
      action: "academic.grid.save",
      entityType: "academic_grid",
      entityId: ({ input }) => input.context.batchId,
      campusId: ({ input }) => input.context.campusId,
      meta: ({ input, result }) => ({ context: input.context, changedCells: result.changedCells }),
    },
  },
  saveAcademicSchema,
  async ({ input, policy, tx, viewer }) => {
    if (!viewer.authenticated) throw new UnauthenticatedError();
    return applyAcademicChanges(policy, input, viewer.userId, "grid", tx);
  },
);

export const academicHistoryAction = action(
  {
    key: "academic.history",
    module: "academics",
    policy: async (viewer, _input, ctx) => {
      if (!viewer.authenticated) throw new UnauthenticatedError();
      const scope = await ctx.scopeFor("academics", "read");
      assertAcademicReadScope(scope);
      return scope;
    },
  },
  z.strictObject({ studentId: z.uuid() }),
  async ({ policy, input, tx }) => getAcademicHistory(policy, input.studentId, tx),
);

export async function applyAcademicChanges(
  policy: Scope,
  rawInput: unknown,
  actorUserId: string,
  source: "grid" | "import",
  tx: Executor,
): Promise<AcademicSaveResult> {
  const input = saveAcademicSchema.parse(rawInput);
  assertAcademicManagerScope(policy);
  assertCampusInScope(policy, input.context.campusId);

  const ids = input.rows.map((r) => r.studentId).sort();
  await tx
    .select({ id: schema.student.id })
    .from(schema.student)
    .where(inArray(schema.student.id, ids))
    .orderBy(asc(schema.student.id))
    .for("update");
  const current = new Map(
    (await getAcademicGrid(policy, input.context, tx)).map((r) => [r.studentId, r]),
  );
  const changedStudents: string[] = [];
  let changedCells = 0;
  for (const row of input.rows) {
    const existing = current.get(row.studentId);
    if (!existing)
      throw new NotFoundError("Student is no longer in the selected campus and batch.");
    const fields = ACADEMIC_COLUMNS;
    if (
      fields.some(
        ({ key }) => canonicalAcademicValue(row.before[key] ?? "") !== existing.values[key],
      )
    )
      throw new ValidationError(
        `Marks changed for ${existing.rollNo}. Reload and review before saving.`,
      );
    const changes = fields.filter(
      ({ key }) => canonicalAcademicValue(row.values[key] ?? "") !== existing.values[key],
    );
    if (!changes.length) continue;
    const v = row.values;
    const common = { studentId: row.studentId, updatedBy: actorUserId, updatedAt: new Date() };
    const values = {
      ...common,
      semesterNo: input.context.semesterNo,
      sessionId: input.context.sessionId,
      sgpa: v.sgpa!,
    };
    await tx
      .insert(schema.semesterResult)
      .values(values)
      .onConflictDoUpdate({
        target: [schema.semesterResult.studentId, schema.semesterResult.semesterNo],
        set: values,
      });
    for (const { key } of changes) {
      await writeAudit(
        {
          actor: { kind: "user", userId: actorUserId },
          action: `academic.semester.${key}`,
          entityType: "academic_cell",
          entityId: row.studentId,
          campusId: input.context.campusId,
          before: { value: existing.values[key] || null },
          after: { value: canonicalAcademicValue(v[key] ?? "") || null },
          meta: {
            student: row.studentId,
            field: key,
            editor: actorUserId,
            at: new Date().toISOString(),
            source,
            context: input.context,
          },
        },
        tx,
      );
      changedCells++;
    }
    changedStudents.push(row.studentId);
  }
  for (const studentId of changedStudents) await enqueueStudentRecompute(studentId, tx);
  return { changedCells, change: { studentIds: changedStudents, source } };
}
