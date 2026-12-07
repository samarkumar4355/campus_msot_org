import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { can, scopeFor } from "@campus-msot/core/authz";
import {
  findForbiddenKeys,
  schema,
  seedAuthzFixtures,
  withAuthzRollback,
} from "@campus-msot/core/authz/testing";
import {
  DEFAULT_SCORING_CONFIG_V1,
  activateScoringConfigAction,
  duplicateScoringConfigAction,
  previewScoringConfig,
  recomputeAll,
  recomputeRanks,
  recomputeStudent,
  saveScoringConfigDraftAction,
  getOwnStudentReadiness,
} from "@campus-msot/core/scoring";

import { probeDeps } from "./hq-probes";

describe("scoring configuration", () => {
  it("projects only own cohort readiness, never campus or MSOT ranks", () =>
    withAuthzRollback(async (tx) => {
      const fixtures = await seedAuthzFixtures(tx);
      const viewer = fixtures.fixtures.stuG1.viewer;
      await tx
        .insert(schema.scoringConfigVersion)
        .values({ version: 1, status: "active", config: DEFAULT_SCORING_CONFIG_V1 })
        .onConflictDoNothing({ target: schema.scoringConfigVersion.version });
      await recomputeStudent(viewer.student!.id, "2026-12-01", tx, false);
      const scope = await scopeFor(viewer, "readiness", "read", { db: tx, studentContext: true });
      const result = await getOwnStudentReadiness(viewer, scope, tx);
      expect(result.score?.areas).toHaveLength(7);
      expect(
        findForbiddenKeys(result, [
          "campusRank",
          "campusSize",
          "msotRank",
          "msotSize",
          "msotYearRank",
          "campus_rank",
          "msot_rank",
        ]),
      ).toEqual([]);
      await expect(
        getOwnStudentReadiness(fixtures.fixtures.stuG2.viewer, scope, tx),
      ).rejects.toThrow();
    }));
  it("denies a student permission to read another student's readiness", () =>
    withAuthzRollback(async (tx) => {
      const fixtures = await seedAuthzFixtures(tx);
      const viewer = fixtures.fixtures.stuG1.viewer;
      expect(
        can(viewer, "readiness:read", { studentId: fixtures.fixtures.stuG2.studentId! }).allowed,
      ).toBe(false);
      expect(can(viewer, "readiness:read", { studentId: viewer.student!.id }).allowed).toBe(true);
    }));
  it("previews edited weights, activates, recomputes every active student and updates ranks", () =>
    withAuthzRollback(async (tx) => {
      const fixtures = await seedAuthzFixtures(tx);
      const studentId = fixtures.fixtures.stuG1.studentId!;
      const [sgpaSession] = await tx
        .insert(schema.academicSession)
        .values({ label: "SCORING SGPA", startsOn: "2026-01-01", endsOn: "2026-12-31" })
        .returning();
      await tx.insert(schema.semesterResult).values({
        studentId,
        sessionId: sgpaSession!.id,
        semesterNo: 1,
        sgpa: "10",
        updatedBy: fixtures.fixtures.sa.viewer.userId!,
      });
      await tx
        .insert(schema.scoringConfigVersion)
        .values({ version: 1, status: "active", config: DEFAULT_SCORING_CONFIG_V1 })
        .onConflictDoNothing({ target: schema.scoringConfigVersion.version });
      await recomputeStudent(studentId, "2026-12-01", tx, false);
      const [before] = await tx
        .select()
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      expect(Number(before?.total)).toBe(20);
      const [active] = await tx
        .select()
        .from(schema.scoringConfigVersion)
        .where(eq(schema.scoringConfigVersion.status, "active"));
      const deps = probeDeps({ tx, fixtures, viewer: fixtures.fixtures.sa.viewer });
      const draft = await duplicateScoringConfigAction(
        { sourceId: active!.id, note: "Weight audit" },
        deps,
      );
      const config = structuredClone(DEFAULT_SCORING_CONFIG_V1);
      config.weights.academics = 30;
      config.weights.dsa = 20;
      config.thresholds.almost = 13;
      await saveScoringConfigDraftAction({ id: draft.id, note: "Weight audit", config }, deps);
      const preview = await previewScoringConfig(config, DEFAULT_SCORING_CONFIG_V1, 25, tx);
      expect(preview.movements["Needs Work → Almost"]).toBeGreaterThanOrEqual(1);
      await activateScoringConfigAction({ id: draft.id }, deps);
      const batch = await recomputeAll("2026-12-01", draft.id, tx);
      expect(batch).toMatchObject({ skipped: false });
      expect(batch.changed).toBeGreaterThanOrEqual(1);
      expect(await recomputeRanks(tx)).toBeGreaterThanOrEqual(1);
      const [after] = await tx
        .select()
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      expect(Number(after?.total)).toBe(30);
      expect(after?.category).toBe("Almost");
      expect(after?.configVersionId).toBe(draft.id);
      expect(after?.batchRank).toBeGreaterThanOrEqual(1);
      expect(after?.msotRank).toBeGreaterThanOrEqual(1);
    }));
  it("AC-RDY-05 applies new category thresholds after activation and recomputation", () =>
    withAuthzRollback(async (tx) => {
      const fixtures = await seedAuthzFixtures(tx);
      const studentId = fixtures.fixtures.stuG1.studentId!;
      await tx
        .insert(schema.scoringConfigVersion)
        .values({ version: 1, status: "active", config: DEFAULT_SCORING_CONFIG_V1 })
        .onConflictDoNothing({ target: schema.scoringConfigVersion.version });
      await recomputeStudent(studentId, "2026-12-01", tx, false);
      const [before] = await tx
        .select()
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      expect(before?.category).toBe("Needs Work");
      const [active] = await tx
        .select()
        .from(schema.scoringConfigVersion)
        .where(eq(schema.scoringConfigVersion.status, "active"));
      const deps = probeDeps({ tx, fixtures, viewer: fixtures.fixtures.sa.viewer });
      const draft = await duplicateScoringConfigAction(
        { sourceId: active!.id, note: "Threshold change" },
        deps,
      );
      const config = structuredClone(DEFAULT_SCORING_CONFIG_V1);
      config.thresholds = { ready: 1, almost: 0 };
      await saveScoringConfigDraftAction({ id: draft.id, note: "Threshold change", config }, deps);
      await activateScoringConfigAction({ id: draft.id }, deps);
      const result = await recomputeStudent(studentId, "2026-12-01", tx, false);
      expect(result.changed).toBe(true);
      const [after] = await tx
        .select()
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      expect(after?.configVersionId).toBe(draft.id);
      expect(after?.category).toBe("Almost");
      expect(after?.total).toBe(before?.total);
    }));
  it("full preview includes active students without a current year mapping", () =>
    withAuthzRollback(async (tx) => {
      const fixtures = await seedAuthzFixtures(tx);
      const before = await previewScoringConfig(
        DEFAULT_SCORING_CONFIG_V1,
        DEFAULT_SCORING_CONFIG_V1,
        1000,
        tx,
      );
      const [batch] = await tx
        .insert(schema.batch)
        .values({
          campusId: fixtures.campuses.G.id,
          startYear: 2039,
          endYear: 2043,
          label: `2039-2043-${randomUUID().slice(0, 8)}`,
        })
        .returning();
      const suffix = randomUUID().slice(0, 8);
      const [student] = await tx
        .insert(schema.student)
        .values({
          campusId: fixtures.campuses.G.id,
          rollNo: `RDY-${suffix}`,
          fullName: "Readiness Preview",
          officialEmail: `rdy-${suffix}@students.mirai.test`,
          status: "active",
        })
        .returning();
      if (!batch || !student) throw new Error("Preview fixture creation failed");
      await tx.insert(schema.enrolment).values({
        studentId: student.id,
        batchId: batch.id,
        startsOn: "2026-01-01",
        reason: "admission",
        isActive: true,
      });
      const after = await previewScoringConfig(
        DEFAULT_SCORING_CONFIG_V1,
        DEFAULT_SCORING_CONFIG_V1,
        1000,
        tx,
      );
      expect(after.sampleSize).toBe(before.sampleSize + 1);
    }));
  it("AC-RDY-04 rejects invalid weights, activates one version, audits and queues recompute", () =>
    withAuthzRollback(async (tx) => {
      const fixtures = await seedAuthzFixtures(tx);
      const viewer = fixtures.fixtures.sa.viewer;
      await tx
        .insert(schema.scoringConfigVersion)
        .values({ version: 1, status: "active", config: DEFAULT_SCORING_CONFIG_V1 })
        .onConflictDoNothing({ target: schema.scoringConfigVersion.version });
      const [active] = await tx
        .select()
        .from(schema.scoringConfigVersion)
        .where(eq(schema.scoringConfigVersion.status, "active"));
      expect(active).toBeDefined();
      const deps = probeDeps({ tx, fixtures, viewer });
      const duplicate = await duplicateScoringConfigAction(
        { sourceId: active!.id, note: "Integration test" },
        deps,
      );
      const invalid = structuredClone(DEFAULT_SCORING_CONFIG_V1);
      invalid.weights.academics = 14;
      await expect(
        saveScoringConfigDraftAction({ id: duplicate.id, note: "Invalid", config: invalid }, deps),
      ).rejects.toThrow();
      const [unchanged] = await tx
        .select()
        .from(schema.scoringConfigVersion)
        .where(eq(schema.scoringConfigVersion.id, duplicate.id));
      expect(unchanged?.note).toBe("Integration test");
      await saveScoringConfigDraftAction(
        { id: duplicate.id, note: "Ready", config: DEFAULT_SCORING_CONFIG_V1 },
        deps,
      );
      await activateScoringConfigAction({ id: duplicate.id }, deps);
      const counts = await tx.execute<{ active: number; retired: number; queued: number }>(sql`
        SELECT (SELECT count(*)::int FROM scoring_config_version WHERE status = 'active') AS active,
               (SELECT count(*)::int FROM scoring_config_version WHERE status = 'retired') AS retired,
               (SELECT count(*)::int FROM pgboss.job WHERE name = 'readiness.recompute.all' AND state = 'created') AS queued
      `);
      expect(counts.rows[0]).toMatchObject({ active: 1, queued: 1 });
      expect(counts.rows[0]!.retired).toBeGreaterThanOrEqual(1);
      const [audit] = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "scoring.config_activate"));
      expect(audit?.entityId).toBe(duplicate.id);
      expect(audit?.before).toMatchObject({ id: active!.id, status: "active" });
      expect(audit?.after).toMatchObject({ id: duplicate.id, status: "active" });
    }));
});
