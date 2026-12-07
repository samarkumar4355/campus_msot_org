import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { makeBatch, makeCampus, makeStudent, makeUser } from "@campus-msot/db/test-fixtures";
import { expectPgError, testDb, testOwnerPool, withRollback } from "@campus-msot/db/test-harness";

import { scopeFor } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { DEFAULT_SCORING_CONFIG_V1 } from "./config";
import { recomputeStudent } from "./recompute";
import { compareSnapshots, getOwnStudentSnapshotHistory } from "./snapshot-read";
import { freezeSnapshot, snapshotLabelSchema } from "./snapshots";

async function activeConfig(db: Parameters<typeof makeUser>[0]) {
  const [existing] = await db
    .select()
    .from(schema.scoringConfigVersion)
    .where(eq(schema.scoringConfigVersion.status, "active"));
  if (existing) return { config: existing, created: false };
  const [config] = await db
    .insert(schema.scoringConfigVersion)
    .values({
      version: 1,
      status: "active",
      config: DEFAULT_SCORING_CONFIG_V1,
    })
    .returning();
  if (!config) throw new Error("Scoring config was not created");
  return { config, created: true };
}

describe("quarterly snapshots", () => {
  it("validates quarter labels in Zod and PostgreSQL, and enforces uniqueness", () =>
    withRollback(async (tx) => {
      const user = await makeUser(tx);
      const { config } = await activeConfig(tx);
      expect(snapshotLabelSchema.safeParse("2026-Q4").success).toBe(true);
      for (const label of ["2026-Q0", "2026-Q5", "26-Q4", "2026-q4", "2026-Q4-extra"])
        expect(snapshotLabelSchema.safeParse(label).success).toBe(false);
      await tx
        .insert(schema.readinessSnapshot)
        .values({ label: "2026-Q4", takenBy: user.id, configVersionId: config.id });
      await expectPgError(
        tx,
        (sp) =>
          sp.insert(schema.readinessSnapshot).values({
            label: "2026-Q5",
            takenBy: user.id,
            configVersionId: config.id,
          }),
        { code: "23514", constraint: "readiness_snapshot_label_check" },
      );
      await expectPgError(
        tx,
        (sp) =>
          sp.insert(schema.readinessSnapshot).values({
            label: "2026-Q4",
            takenBy: user.id,
            configVersionId: config.id,
          }),
        { code: "23505", constraint: "readiness_snapshot_label_key" },
      );
    }));

  it("projects only own cohort history, current delta, and scoring-rule changes", () =>
    withRollback(async (tx) => {
      const fixture = await seedAuthzFixtures(tx);
      const viewer = fixture.fixtures.stuG1.viewer;
      const studentId = viewer.student!.id;
      const { config } = await activeConfig(tx);
      await recomputeStudent(studentId, "2026-12-01", tx, false);
      const [score] = await tx
        .select()
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      if (!score) throw new Error("Student score missing");
      const [enrolment] = await tx
        .select()
        .from(schema.enrolment)
        .where(eq(schema.enrolment.studentId, studentId));
      if (!enrolment) throw new Error("Student enrolment missing");
      const [nextConfig] = await tx
        .insert(schema.scoringConfigVersion)
        .values({
          version: 2,
          status: "retired",
          config: DEFAULT_SCORING_CONFIG_V1,
        })
        .returning();
      if (!nextConfig) throw new Error("Second config missing");
      for (const [label, total, configId] of [
        ["2026-Q3", "50.0", config.id],
        ["2026-Q4", "60.0", nextConfig.id],
      ] as const) {
        const [snapshot] = await tx
          .insert(schema.readinessSnapshot)
          .values({
            label,
            takenBy: fixture.fixtures.sa.userId!,
            configVersionId: configId,
          })
          .returning();
        if (!snapshot) throw new Error("Snapshot missing");
        await tx.insert(schema.readinessSnapshotRow).values({
          snapshotId: snapshot.id,
          studentId,
          campusId: viewer.student!.campusId,
          batchId: enrolment.batchId,
          sectionId: enrolment.sectionId,
          configVersionId: configId,
          total,
          academics: score.academics,
          dsa: score.dsa,
          projectsGithub: score.projectsGithub,
          openSource: score.openSource,
          hackathons: score.hackathons,
          category: label === "2026-Q3" ? "Needs Work" : "Almost",
          batchRank: 1,
          batchSize: 2,
          campusRank: 1,
          campusSize: 3,
          msotRank: 1,
          msotSize: 4,
        });
        await tx
          .update(schema.readinessSnapshot)
          .set({
            status: "complete",
            takenAt: label === "2026-Q3" ? new Date("2026-09-30") : new Date("2026-12-31"),
          })
          .where(eq(schema.readinessSnapshot.id, snapshot.id));
      }
      await tx
        .update(schema.readinessScoreCurrent)
        .set({ total: "65.0", configVersionId: config.id })
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      const scope = await scopeFor(viewer, "readiness", "read", { db: tx, studentContext: true });
      const history = await getOwnStudentSnapshotHistory(viewer, scope, tx);
      expect(history.timeline.map((item) => item.label)).toEqual(["2026-Q4", "2026-Q3"]);
      expect(history.timeline[0]).toMatchObject({
        deltaFromPrevious: 10,
        scoringRulesChanged: true,
        batchRank: 1,
        batchSize: 2,
      });
      expect(history.currentDelta).toBe(5);
      expect(history.scoringRulesChanged).toBe(true);
      expect(JSON.stringify(history)).not.toMatch(/msotRank|campusRank|msot_rank/);
      const hqScope = await scopeFor(fixture.fixtures.sa.viewer, "readiness", "read", { db: tx });
      const snapshots = await tx
        .select({ id: schema.readinessSnapshot.id, label: schema.readinessSnapshot.label })
        .from(schema.readinessSnapshot);
      const q3 = snapshots.find((item) => item.label === "2026-Q3");
      const q4 = snapshots.find((item) => item.label === "2026-Q4");
      if (!q3 || !q4) throw new Error("Snapshot comparison fixtures missing");
      const comparison = await compareSnapshots(hqScope, q3.id, q4.id, tx);
      expect(comparison.movements).toContainEqual({ from: "Needs Work", to: "Almost", count: 1 });
      expect(comparison.campuses[0]?.movements).toContainEqual({
        from: "Needs Work",
        to: "Almost",
        count: 1,
      });
      expect(comparison.batches[0]?.movements).toContainEqual({
        from: "Needs Work",
        to: "Almost",
        count: 1,
      });
      await expect(
        getOwnStudentSnapshotHistory(fixture.fixtures.stuG2.viewer, scope, tx),
      ).rejects.toThrow();
    }));

  it("freezes one repeatable-read image despite a concurrent score write, then locks rows", async () => {
    const db = testDb();
    const owner = testOwnerPool();
    const campus = await makeCampus(db, { slug: `snap-${randomUUID().slice(0, 8)}` });
    const batch = await makeBatch(db, campus.id);
    const user = await makeUser(db);
    const student = await makeStudent(db, campus.id, { status: "active" });
    const { config, created } = await activeConfig(db);
    const [snapshot] = await db
      .insert(schema.readinessSnapshot)
      .values({
        label: `2099-Q${Math.floor(Math.random() * 4) + 1}`,
        takenBy: user.id,
        configVersionId: config.id,
      })
      .returning();
    if (!snapshot) throw new Error("Snapshot missing");
    try {
      await db.insert(schema.enrolment).values({
        studentId: student.id,
        batchId: batch.id,
        startsOn: "2026-01-01",
        reason: "admission",
        isActive: true,
      });
      await db.insert(schema.readinessScoreCurrent).values({
        studentId: student.id,
        configVersionId: config.id,
        total: "40.0",
        academics: "10.0",
        dsa: "10.0",
        projectsGithub: "10.0",
        openSource: "0.0",
        hackathons: "0.0",
        category: "Needs Work",
        explanation: {},
        inputHash: "test",
        batchRank: 1,
        batchSize: 1,
      });
      expect(
        await freezeSnapshot(snapshot.id, db, async () => {
          await db
            .update(schema.readinessScoreCurrent)
            .set({ total: "77.7" })
            .where(eq(schema.readinessScoreCurrent.studentId, student.id));
        }),
      ).toBe(1);
      const [frozen] = await db
        .select()
        .from(schema.readinessSnapshotRow)
        .where(eq(schema.readinessSnapshotRow.snapshotId, snapshot.id));
      expect(frozen).toMatchObject({
        total: "40.0",
        batchRank: 1,
        batchSize: 1,
        configVersionId: config.id,
      });
      const [completed] = await db
        .select()
        .from(schema.readinessSnapshot)
        .where(eq(schema.readinessSnapshot.id, snapshot.id));
      expect(completed?.status).toBe("complete");
      expect(completed?.takenAt).toBeInstanceOf(Date);
      await withRollback(async (tx) => {
        await expectPgError(
          tx,
          (sp) =>
            sp
              .update(schema.readinessSnapshotRow)
              .set({ total: "1.0" })
              .where(eq(schema.readinessSnapshotRow.snapshotId, snapshot.id)),
          { code: "42501" },
        );
        await expectPgError(
          tx,
          (sp) =>
            sp
              .delete(schema.readinessSnapshotRow)
              .where(eq(schema.readinessSnapshotRow.snapshotId, snapshot.id)),
          { code: "42501" },
        );
        await expectPgError(
          tx,
          (sp) =>
            sp.insert(schema.readinessSnapshotRow).values({
              ...frozen!,
              studentId: student.id,
            }),
          { code: "23514" },
        );
        await expectPgError(
          tx,
          (sp) =>
            sp
              .update(schema.readinessSnapshot)
              .set({ label: "2098-Q4" })
              .where(eq(schema.readinessSnapshot.id, snapshot.id)),
          { code: "23514" },
        );
        await expectPgError(
          tx,
          (sp) =>
            sp.delete(schema.readinessSnapshot).where(eq(schema.readinessSnapshot.id, snapshot.id)),
          { code: "23514" },
        );
      });
    } finally {
      await owner.query("DELETE FROM readiness_snapshot_row WHERE snapshot_id = $1", [snapshot.id]);
      await owner.query("DELETE FROM readiness_snapshot WHERE id = $1", [snapshot.id]);
      await owner.query("DELETE FROM readiness_score_current WHERE student_id = $1", [student.id]);
      await owner.query("DELETE FROM enrolment WHERE student_id = $1", [student.id]);
      await owner.query("DELETE FROM student WHERE id = $1", [student.id]);
      await owner.query("DELETE FROM batch WHERE id = $1", [batch.id]);
      await owner.query("DELETE FROM campus WHERE id = $1", [campus.id]);
      await owner.query('DELETE FROM "user" WHERE id = $1', [user.id]);
      if (created)
        await owner.query("DELETE FROM scoring_config_version WHERE id = $1", [config.id]);
    }
  });
});
