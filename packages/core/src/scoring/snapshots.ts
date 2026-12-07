import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { getDb, schema, withTransaction, type Database } from "@campus-msot/db";

import { requireFreshAuth } from "../auth";
import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  type Scope,
  type Viewer,
} from "../authz";
import { pgErrorInfo } from "../dal/rules";
import { transactionQueue } from "../jobs/client";
import { scoringAsOfDate } from "./as-of";
import { recomputeAll, recomputeRanks } from "./recompute";
import { getActiveScoringConfig } from "./store";

import type { JobDefinition } from "../jobs/worker";

export const snapshotLabelSchema = z.string().regex(/^[0-9]{4}-Q[1-4]$/);
export const createSnapshotSchema = z.strictObject({
  label: snapshotLabelSchema,
  note: z.string().trim().max(1000).nullable(),
});
export const hideSnapshotSchema = z.strictObject({ id: z.uuid() });

async function snapshotPolicy(
  viewer: Viewer,
  scopeFor: (module: "readiness", intent: "write") => Promise<Scope>,
): Promise<Scope> {
  const decision = can(viewer, "readiness:snapshot_manage", {});
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  if (!viewer.authenticated) throw new ForbiddenError("Sign in required.", "unauthenticated");
  requireFreshAuth(viewer.session, 15);
  return scopeFor("readiness", "write");
}

export const createSnapshotAction = action<
  typeof createSnapshotSchema,
  Scope,
  { id: string; label: string; jobId: string }
>(
  {
    key: "snapshot.create",
    module: "readiness",
    policy: (viewer, _input, ctx) => snapshotPolicy(viewer, ctx.scopeFor),
    audit: {
      action: "snapshot.create",
      entityType: "readiness_snapshot",
      entityId: ({ result }) => result.id,
    },
  },
  createSnapshotSchema,
  async ({ input, viewer, tx }) => {
    if (!viewer.authenticated) throw new ForbiddenError("Sign in required.", "unauthenticated");
    const active = await getActiveScoringConfig(tx);
    let created: { id: string; label: string } | undefined;
    try {
      [created] = await tx
        .insert(schema.readinessSnapshot)
        .values({
          label: input.label,
          note: input.note,
          takenBy: viewer.userId,
          configVersionId: active.id,
        })
        .returning({ id: schema.readinessSnapshot.id, label: schema.readinessSnapshot.label });
    } catch (error) {
      if (pgErrorInfo(error)?.constraint === "readiness_snapshot_label_key")
        throw new ValidationError("That quarter already has a snapshot.", [
          { path: "label", message: "Quarter labels must be unique." },
        ]);
      throw error;
    }
    if (!created) throw new Error("Snapshot could not be created.");
    const jobId = await transactionQueue(tx).send(
      "readiness.snapshot",
      { snapshotId: created.id },
      {
        singletonKey: `rdy:snapshot:${created.id}`,
      },
    );
    if (!jobId) throw new Error("Snapshot job could not be queued.");
    return { ...created, jobId };
  },
);

export const hideSnapshotAction = action(
  {
    key: "snapshot.hide",
    module: "readiness",
    policy: (viewer, _input, ctx) => snapshotPolicy(viewer, ctx.scopeFor),
    audit: {
      action: "snapshot.hide",
      entityType: "readiness_snapshot",
      entityId: ({ input }) => input.id,
    },
  },
  hideSnapshotSchema,
  async ({ input, viewer, tx }) => {
    if (!viewer.authenticated) throw new ForbiddenError("Sign in required.", "unauthenticated");
    const [hidden] = await tx
      .update(schema.readinessSnapshot)
      .set({
        hiddenAt: new Date(),
        hiddenBy: viewer.userId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.readinessSnapshot.id, input.id),
          eq(schema.readinessSnapshot.status, "complete"),
          isNull(schema.readinessSnapshot.hiddenAt),
        ),
      )
      .returning({ id: schema.readinessSnapshot.id });
    if (!hidden) throw new NotFoundError("Visible completed snapshot not found.");
    return hidden;
  },
);

/** The first read establishes one repeatable-read image for every copied score and cohort. */
export async function freezeSnapshot(
  snapshotId: string,
  db: Database = getDb(),
  afterRead?: () => Promise<void>,
): Promise<number> {
  return withTransaction(
    db,
    async (tx) => {
      const [snapshot] = await tx
        .select()
        .from(schema.readinessSnapshot)
        .where(eq(schema.readinessSnapshot.id, snapshotId))
        .limit(1);
      if (!snapshot) throw new NotFoundError("Snapshot not found.");
      if (snapshot.status === "complete") {
        const [count] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(schema.readinessSnapshotRow)
          .where(eq(schema.readinessSnapshotRow.snapshotId, snapshotId));
        return count?.count ?? 0;
      }
      if (snapshot.status !== "running") throw new Error("Snapshot is not running.");
      const active = await getActiveScoringConfig(tx);
      if (active.id !== snapshot.configVersionId)
        throw new Error("Scoring rules changed before the snapshot freeze.");
      await afterRead?.();
      const population = await tx.execute<{ count: number }>(sql`
      SELECT count(*)::int AS count FROM student s
      JOIN enrolment e ON e.student_id = s.id AND e.is_active
      WHERE s.status = 'active'
    `);
      const copied = await tx.execute<{ student_id: string }>(sql`
      INSERT INTO readiness_snapshot_row (
        snapshot_id, student_id, campus_id, batch_id, section_id, config_version_id,
        total, academics, dsa, projects_github, open_source,
        hackathons, category, batch_rank, batch_size,
        campus_rank, campus_size, msot_rank, msot_size, msot_year_rank
      )
      SELECT ${snapshotId}, s.id, s.campus_id, e.batch_id, e.section_id, r.config_version_id,
        r.total, r.academics, r.dsa, r.projects_github, r.open_source,
        r.hackathons, r.category, r.batch_rank, r.batch_size,
        r.campus_rank, r.campus_size, r.msot_rank, r.msot_size, r.msot_year_rank
      FROM student s JOIN enrolment e ON e.student_id = s.id AND e.is_active
      JOIN readiness_score_current r ON r.student_id = s.id
      WHERE s.status = 'active' AND r.config_version_id = ${snapshot.configVersionId}
      RETURNING student_id
    `);
      const count = copied.rows.length;
      if (count !== population.rows[0]?.count)
        throw new Error("Active student scores were incomplete at freeze.");
      await tx
        .update(schema.readinessSnapshot)
        .set({
          status: "complete",
          takenAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.readinessSnapshot.id, snapshotId));
      return count;
    },
    { isolationLevel: "repeatable read" },
  );
}

const snapshotJobSchema = z.strictObject({ snapshotId: z.uuid() });
export const snapshotJob: JobDefinition<z.output<typeof snapshotJobSchema>> = {
  name: "readiness.snapshot",
  schema: snapshotJobSchema,
  singletonKey: (data) => `rdy:snapshot:${data.snapshotId}`,
  async handler(data, context) {
    const [snapshot] = await context.db
      .select()
      .from(schema.readinessSnapshot)
      .where(eq(schema.readinessSnapshot.id, data.snapshotId))
      .limit(1);
    if (!snapshot) throw new NotFoundError("Snapshot not found.");
    if (snapshot.status === "complete")
      return { rows: await freezeSnapshot(data.snapshotId, context.db) };
    if (snapshot.status !== "running") throw new Error("Snapshot is not running.");
    const recomputed = await recomputeAll(
      scoringAsOfDate(new Date()),
      snapshot.configVersionId,
      context.db,
    );
    if (recomputed.skipped) throw new Error("Scoring rules changed before recomputation.");
    await recomputeRanks(context.db);
    return { rows: await freezeSnapshot(data.snapshotId, context.db) };
  },
  async onFinalFailure(data, context) {
    await context.db
      .update(schema.readinessSnapshot)
      .set({ status: "failed", updatedAt: new Date() })
      .where(
        and(
          eq(schema.readinessSnapshot.id, data.snapshotId),
          eq(schema.readinessSnapshot.status, "running"),
        ),
      );
  },
};
