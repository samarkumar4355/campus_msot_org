import { createHash } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import { transactionQueue } from "../jobs/client";
import { computeReadiness } from "./engine";
import { loadScoringInputs } from "./preview-inputs";
import { getActiveScoringConfig } from "./store";

export interface RecomputeResult {
  readonly changed: boolean;
  readonly removed: boolean;
  readonly inputHash: string | null;
}

export function scoringInputHash(
  configVersionId: string,
  inputs: Parameters<typeof computeReadiness>[0],
): string {
  return createHash("sha256").update(JSON.stringify({ configVersionId, inputs })).digest("hex");
}

export async function enqueueStudentRecompute(
  studentId: string,
  db: Executor = getDb(),
): Promise<string | null> {
  return transactionQueue(db).send(
    "readiness.recompute.student",
    { studentId },
    { singletonKey: `rdy:student:${studentId}`, startAfter: new Date(Date.now() + 60_000) },
  );
}

export async function enqueueRanks(db: Executor = getDb()): Promise<string | null> {
  return transactionQueue(db).send(
    "readiness.ranks",
    {},
    { singletonKey: "rdy:ranks", startAfter: new Date(Date.now() + 5 * 60_000) },
  );
}

export async function recomputeStudent(
  studentId: string,
  asOf: string,
  db: Executor = getDb(),
  queueRanks = true,
): Promise<RecomputeResult> {
  const [student] = await db
    .select({ id: schema.student.id })
    .from(schema.student)
    .innerJoin(
      schema.enrolment,
      and(eq(schema.enrolment.studentId, schema.student.id), eq(schema.enrolment.isActive, true)),
    )
    .where(and(eq(schema.student.id, studentId), eq(schema.student.status, "active")))
    .limit(1);
  if (!student) {
    const deleted = await db
      .delete(schema.readinessScoreCurrent)
      .where(eq(schema.readinessScoreCurrent.studentId, studentId))
      .returning({ studentId: schema.readinessScoreCurrent.studentId });
    if (deleted.length && queueRanks) await enqueueRanks(db);
    return { changed: deleted.length > 0, removed: true, inputHash: null };
  }
  const active = await getActiveScoringConfig(db);
  const inputs = await loadScoringInputs(studentId, asOf, active.config, db);
  const inputHash = scoringInputHash(active.id, inputs);
  const [previous] = await db
    .select({
      inputHash: schema.readinessScoreCurrent.inputHash,
      configVersionId: schema.readinessScoreCurrent.configVersionId,
    })
    .from(schema.readinessScoreCurrent)
    .where(eq(schema.readinessScoreCurrent.studentId, studentId));
  if (previous?.inputHash === inputHash && previous.configVersionId === active.id)
    return { changed: false, removed: false, inputHash };
  const score = computeReadiness(inputs, active.config);
  const values = {
    studentId,
    configVersionId: active.id,
    total: score.total.toFixed(1),
    academics: score.areas.academics.display.toFixed(1),
    dsa: score.areas.dsa.display.toFixed(1),
    projectsGithub: score.areas.projectsGithub.display.toFixed(1),
    openSource: score.areas.openSource.display.toFixed(1),
    hackathons: score.areas.hackathons.display.toFixed(1),
    category: score.category,
    explanation: score.explanation,
    inputHash,
    computedAt: new Date(),
  };
  await db.insert(schema.readinessScoreCurrent).values(values).onConflictDoUpdate({
    target: schema.readinessScoreCurrent.studentId,
    set: values,
  });
  if (queueRanks) await enqueueRanks(db);
  return { changed: true, removed: false, inputHash };
}

export async function recomputeAll(
  asOf: string,
  expectedConfigVersionId: string | undefined,
  db: Executor = getDb(),
): Promise<{ changed: number; skipped: boolean }> {
  const active = await getActiveScoringConfig(db);
  if (expectedConfigVersionId && expectedConfigVersionId !== active.id)
    return { changed: 0, skipped: true };
  const students = await db
    .select({ id: schema.student.id })
    .from(schema.student)
    .innerJoin(
      schema.enrolment,
      and(eq(schema.enrolment.studentId, schema.student.id), eq(schema.enrolment.isActive, true)),
    )
    .where(eq(schema.student.status, "active"))
    .orderBy(schema.student.id);
  let changed = 0;
  for (const student of students) {
    const result = await recomputeStudent(student.id, asOf, db, false);
    if (result.changed) changed++;
  }
  await db.execute(sql`
    DELETE FROM readiness_score_current r WHERE NOT EXISTS (
      SELECT 1 FROM student s JOIN enrolment e ON e.student_id = s.id AND e.is_active
      WHERE s.id = r.student_id AND s.status = 'active'
    )
  `);
  await enqueueRanks(db);
  return { changed, skipped: false };
}

export async function recomputeRanks(db: Executor = getDb()): Promise<number> {
  const result = await db.execute<{ student_id: string }>(sql`
    WITH population AS (
      SELECT r.student_id, r.total, s.campus_id, e.batch_id, bsy.year_of_study
      FROM readiness_score_current r
      JOIN student s ON s.id = r.student_id AND s.status = 'active'
      JOIN enrolment e ON e.student_id = s.id AND e.is_active
      LEFT JOIN academic_session acs ON acs.is_current
      LEFT JOIN batch_session_year bsy ON bsy.batch_id = e.batch_id AND bsy.session_id = acs.id
    ), ranked AS (
      SELECT student_id,
        rank() OVER (PARTITION BY campus_id, batch_id ORDER BY total DESC)::int AS batch_rank,
        count(*) OVER (PARTITION BY campus_id, batch_id)::int AS batch_size,
        rank() OVER (PARTITION BY campus_id ORDER BY total DESC)::int AS campus_rank,
        count(*) OVER (PARTITION BY campus_id)::int AS campus_size,
        rank() OVER (ORDER BY total DESC)::int AS msot_rank,
        count(*) OVER ()::int AS msot_size,
        CASE WHEN year_of_study IS NOT NULL THEN
          rank() OVER (PARTITION BY year_of_study ORDER BY total DESC)::int
        END AS msot_year_rank
      FROM population
    ), updates AS (
      SELECT r.student_id, k.batch_rank, k.batch_size, k.campus_rank, k.campus_size,
        k.msot_rank, k.msot_size, k.msot_year_rank
      FROM readiness_score_current r LEFT JOIN ranked k ON k.student_id = r.student_id
    )
    UPDATE readiness_score_current r SET
      batch_rank = u.batch_rank, batch_size = u.batch_size,
      campus_rank = u.campus_rank, campus_size = u.campus_size,
      msot_rank = u.msot_rank, msot_size = u.msot_size,
      msot_year_rank = u.msot_year_rank
    FROM updates u WHERE r.student_id = u.student_id
    RETURNING r.student_id
  `);
  return result.rows.length;
}

export async function scoresUpdating(db: Executor = getDb()): Promise<boolean> {
  const result = await db.execute<{ updating: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM pgboss.job WHERE name = 'readiness.recompute.all'
        AND state IN ('created', 'retry', 'active')
    ) AS updating
  `);
  return result.rows[0]?.updating ?? false;
}
