import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import {
  makeBatch,
  makeCampus,
  makeExternalAccount,
  makeSession,
  makeStudent,
  makeUser,
} from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { transactionQueue } from "../jobs/client";
import { DEFAULT_SCORING_CONFIG_V1 } from "./config";
import { computeReadiness } from "./engine";
import { recomputeAllJob } from "./jobs";
import { loadScoringInputs } from "./preview-inputs";
import {
  enqueueRanks,
  enqueueStudentRecompute,
  recomputeAll,
  recomputeRanks,
  recomputeStudent,
  scoresUpdating,
} from "./recompute";

const asOf = "2026-12-01";

async function setup(db: Executor) {
  const campus = await makeCampus(db);
  const batch = await makeBatch(db, campus.id);
  const student = await makeStudent(db, campus.id, { status: "active" });
  const user = await makeUser(db);
  await db.insert(schema.enrolment).values({
    studentId: student.id,
    batchId: batch.id,
    startsOn: "2026-01-01",
    reason: "admission",
    isActive: true,
  });
  await db
    .insert(schema.scoringConfigVersion)
    .values({ version: 1, status: "active", config: DEFAULT_SCORING_CONFIG_V1 })
    .onConflictDoNothing({ target: schema.scoringConfigVersion.version });
  return { campus, batch, student, user };
}

describe("loadScoringInputs verified-only rules", () => {
  it("loads every semester SGPA in semester order and no other marks", () =>
    withRollback(async (db) => {
      const { student, user } = await setup(db);
      const oldSession = await makeSession(db);
      const currentSession = await makeSession(db, { isCurrent: true });
      await db.insert(schema.batchSessionYear).values({
        batchId: (
          await db
            .select({ id: schema.enrolment.batchId })
            .from(schema.enrolment)
            .where(eq(schema.enrolment.studentId, student.id))
        )[0]!.id,
        sessionId: currentSession.id,
        yearOfStudy: 2,
      });
      await db.insert(schema.semesterResult).values([
        {
          studentId: student.id,
          semesterNo: 2,
          sessionId: currentSession.id,
          sgpa: "7.60",
          updatedBy: user.id,
        },
        {
          studentId: student.id,
          semesterNo: 1,
          sessionId: oldSession.id,
          sgpa: "8.20",
          updatedBy: user.id,
        },
      ]);
      const inputs = await loadScoringInputs(student.id, asOf, DEFAULT_SCORING_CONFIG_V1, db);
      expect(inputs).toMatchObject({
        year: 2,
        sgpas: [8.2, 7.6],
      });
      expect(inputs).not.toHaveProperty("cgpa");
      expect(inputs).not.toHaveProperty("assessments");
    }));

  it("requires matching provenance and sync state for platform stats", () =>
    withRollback(async (db) => {
      const { student, user } = await setup(db);
      const account = await makeExternalAccount(db, student.id, {
        platform: "leetcode",
        profileUrl: "https://leetcode.com/u/test-user/",
      });
      await db
        .insert(schema.platformSyncState)
        .values({ externalAccountId: account.id, status: "manual_pending" });
      await db.insert(schema.codingMetricsCurrent).values({
        studentId: student.id,
        platform: "leetcode",
        solvedEasy: 20,
        solvedMedium: 10,
        solvedHard: 2,
        rating: 1600,
        source: "manual",
        verifiedBy: user.id,
        asOf: new Date(asOf),
      });
      const read = () => loadScoringInputs(student.id, asOf, DEFAULT_SCORING_CONFIG_V1, db);
      expect((await read()).leetcode.state).toBe("manual_pending");
      expect(computeReadiness(await read(), DEFAULT_SCORING_CONFIG_V1).areas.dsa.display).toBe(0);
      await db
        .update(schema.platformSyncState)
        .set({ status: "manual_verified" })
        .where(eq(schema.platformSyncState.externalAccountId, account.id));
      expect((await read()).leetcode.state).toBe("manual_verified");
      await db
        .update(schema.platformSyncState)
        .set({ status: "ok" })
        .where(eq(schema.platformSyncState.externalAccountId, account.id));
      expect((await read()).leetcode.state).toBe("failed");
      await db
        .update(schema.codingMetricsCurrent)
        .set({ source: "api", verifiedBy: null })
        .where(eq(schema.codingMetricsCurrent.studentId, student.id));
      expect((await read()).leetcode.state).toBe("api_ok");
      await db
        .update(schema.platformSyncState)
        .set({ status: "stale" })
        .where(eq(schema.platformSyncState.externalAccountId, account.id));
      expect((await read()).leetcode.state).toBe("api_stale");
      await db
        .update(schema.codingMetricsCurrent)
        .set({ solvedHard: null })
        .where(eq(schema.codingMetricsCurrent.studentId, student.id));
      expect((await read()).leetcode.state).toBe("failed");
      const gfg = await makeExternalAccount(db, student.id, {
        platform: "gfg",
        profileUrl: "https://www.geeksforgeeks.org/user/test-user/",
      });
      await db
        .insert(schema.platformSyncState)
        .values({ externalAccountId: gfg.id, status: "manual_verified" });
      await db.insert(schema.codingMetricsCurrent).values({
        studentId: student.id,
        platform: "gfg",
        solvedTotal: 25,
        source: "manual",
        verifiedBy: user.id,
        asOf: new Date(asOf),
      });
      expect((await read()).gfg).toMatchObject({ solved: 25, state: "manual_verified" });
      const codeforces = await makeExternalAccount(db, student.id, { platform: "codeforces" });
      await db
        .insert(schema.platformSyncState)
        .values({ externalAccountId: codeforces.id, status: "stale" });
      await db.insert(schema.codingMetricsCurrent).values({
        studentId: student.id,
        platform: "codeforces",
        rating: 1100,
        source: "api",
        asOf: new Date(asOf),
      });
      expect((await read()).platformRatings.codeforces).toMatchObject({
        current: 1100,
        state: "api_stale",
      });
    }));

  it("counts only verified current-version work with reviewer controls", () =>
    withRollback(async (db) => {
      const { campus, student, user } = await setup(db);
      const verified = await db
        .insert(schema.workItem)
        .values({
          studentId: student.id,
          campusId: campus.id,
          kind: "project",
          status: "pending",
          title: "Verified project",
        })
        .returning();
      const draft = await db
        .insert(schema.workItem)
        .values({
          studentId: student.id,
          campusId: campus.id,
          kind: "project",
          status: "draft",
          title: "Draft project",
        })
        .returning();
      for (const item of [...verified, ...draft])
        await db.insert(schema.project).values({
          workItemId: item.id,
          shortDesc: "Test",
          longDesc: "Test",
          category: "personal",
          role: "Developer",
          techTags: [],
          liveUrl: "https://example.test/app",
        });
      await db.insert(schema.workReview).values({
        workItemId: verified[0]!.id,
        itemVersion: 1,
        reviewerUserId: user.id,
        decision: "verified",
        mentorRating: 4,
        liveLinkOk: true,
        realUsersConfirmed: false,
      });
      await db
        .update(schema.workItem)
        .set({ status: "verified", verifiedAt: new Date(asOf) })
        .where(eq(schema.workItem.id, verified[0]!.id));
      const [program] = await db
        .insert(schema.workItem)
        .values({
          studentId: student.id,
          campusId: campus.id,
          kind: "oss_program",
          status: "pending",
          title: "GSoC",
        })
        .returning();
      const [hackathon] = await db
        .insert(schema.workItem)
        .values({
          studentId: student.id,
          campusId: campus.id,
          kind: "hackathon",
          status: "pending",
          title: "Hackathon",
        })
        .returning();
      await db.insert(schema.ossProgram).values({
        workItemId: program!.id,
        program: "gsoc",
        year: 2026,
        org: "Test Org",
        proofUrl: "https://example.test/gsoc",
      });
      await db.insert(schema.hackathonEntry).values({
        workItemId: hackathon!.id,
        eventName: "Test Hackathon",
        organiser: "Test Org",
        level: "national",
        result: "finalist",
        eventDate: asOf,
        proofUrl: "https://example.test/hackathon",
      });
      for (const item of [program!, hackathon!]) {
        await db.insert(schema.workReview).values({
          workItemId: item.id,
          itemVersion: 1,
          reviewerUserId: user.id,
          decision: "verified",
        });
        await db
          .update(schema.workItem)
          .set({ status: "verified", verifiedAt: new Date(asOf) })
          .where(eq(schema.workItem.id, item.id));
      }
      const inputs = await loadScoringInputs(student.id, asOf, DEFAULT_SCORING_CONFIG_V1, db);
      expect(inputs.projects).toEqual([
        { mentorRating: 4, liveLinkOk: true, realUsersConfirmed: false },
      ]);
      expect(inputs.verifiedOssPrograms).toEqual(["gsoc"]);
      expect(inputs.verifiedHackathons).toEqual([{ level: "national", result: "finalist" }]);
      await db
        .update(schema.workItem)
        .set({ archivedAt: new Date() })
        .where(eq(schema.workItem.id, verified[0]!.id));
      expect(
        (await loadScoringInputs(student.id, asOf, DEFAULT_SCORING_CONFIG_V1, db)).projects,
      ).toEqual([]);
    }));

  it("AC-OSS-04 counts only qualifying, merged, external, verified-account PRs", () =>
    withRollback(async (db) => {
      const { student } = await setup(db);
      const account = await makeExternalAccount(db, student.id, {
        platform: "github",
        handle: "verified-author",
        handleNormalized: "verified-author",
        profileUrl: "https://github.com/verified-author",
        platformUserId: "100",
        ownershipVerifiedAt: new Date(asOf),
      });
      const [externalOwner] = await db
        .insert(schema.ghOwner)
        .values({
          githubId: "200",
          login: "external-org",
          type: "Organization",
          htmlUrl: "https://github.com/external-org",
        })
        .returning();
      const [selfOwner] = await db
        .insert(schema.ghOwner)
        .values({
          githubId: "100",
          login: "verified-author",
          type: "User",
          htmlUrl: "https://github.com/verified-author",
        })
        .returning();
      const [externalRepo] = await db
        .insert(schema.ghRepository)
        .values({
          githubId: "300",
          ownerId: externalOwner!.id,
          fullName: "external-org/repo",
          isFork: false,
          htmlUrl: "https://github.com/external-org/repo",
        })
        .returning();
      const [selfRepo] = await db
        .insert(schema.ghRepository)
        .values({
          githubId: "301",
          ownerId: selfOwner!.id,
          fullName: "verified-author/repo",
          isFork: false,
          htmlUrl: "https://github.com/verified-author/repo",
        })
        .returning();
      const base = {
        externalAccountId: account.id,
        studentId: student.id,
        authorGithubId: "100",
        authorLogin: "verified-author",
        number: 1,
        title: "PR",
        htmlUrl: "https://github.com/external-org/repo/pull/1",
        state: "closed" as const,
        mergedAt: new Date(asOf),
        ghCreatedAt: new Date(asOf),
        ghUpdatedAt: new Date(asOf),
        isDraft: false,
        lastSyncedAt: new Date(asOf),
        qualifying: true,
      };
      await db.insert(schema.ghPullRequest).values([
        { ...base, githubId: "401", nodeId: "PR401", repositoryId: externalRepo!.id },
        {
          ...base,
          githubId: "402",
          nodeId: "PR402",
          repositoryId: externalRepo!.id,
          mergedAt: null,
        },
        { ...base, githubId: "403", nodeId: "PR403", repositoryId: selfRepo!.id },
        {
          ...base,
          githubId: "404",
          nodeId: "PR404",
          repositoryId: externalRepo!.id,
          disqualifyReason: "admin_disqualified",
          disqualifiedBy: (await makeUser(db)).id,
          adminReason: "Excluded",
        },
        {
          ...base,
          githubId: "405",
          nodeId: "PR405",
          repositoryId: externalRepo!.id,
          qualifying: false,
        },
      ]);
      const read = () => loadScoringInputs(student.id, asOf, DEFAULT_SCORING_CONFIG_V1, db);
      expect((await read()).mergedExternalVerified).toBe(1);
      await db
        .update(schema.externalAccount)
        .set({ ownershipVerifiedAt: null })
        .where(eq(schema.externalAccount.id, account.id));
      expect((await read()).mergedExternalVerified).toBe(0);
    }));
});

describe("recomputation and ranks", () => {
  it("full recompute persists active students, removes inactive current rows, and queues ranks", () =>
    withRollback(async (db) => {
      const { campus, batch, student } = await setup(db);
      const inactive = await makeStudent(db, campus.id, { status: "inactive" });
      await db.insert(schema.enrolment).values({
        studentId: inactive.id,
        batchId: batch.id,
        startsOn: "2026-01-01",
        reason: "admission",
        isActive: true,
      });
      const [config] = await db
        .select()
        .from(schema.scoringConfigVersion)
        .where(eq(schema.scoringConfigVersion.status, "active"));
      await db.insert(schema.readinessScoreCurrent).values({
        studentId: inactive.id,
        configVersionId: config!.id,
        total: "50",
        academics: "0",
        dsa: "0",
        projectsGithub: "0",
        openSource: "0",
        hackathons: "0",
        category: "Almost",
        explanation: {},
        inputHash: randomUUID(),
      });
      expect(await recomputeAll(asOf, config!.id, db)).toEqual({ changed: 1, skipped: false });
      const rows = await db.select().from(schema.readinessScoreCurrent);
      expect(rows.map((row) => row.studentId)).toEqual([student.id]);
      const queued = await db.execute<{ count: number }>(
        sql`SELECT count(*)::int AS count FROM pgboss.job WHERE name = 'readiness.ranks' AND state = 'created'`,
      );
      expect(queued.rows[0]?.count).toBe(1);
    }));
  it("short-circuits unchanged input hash and writes after an official input change", () =>
    withRollback(async (db) => {
      const { student, user } = await setup(db);
      const first = await recomputeStudent(student.id, asOf, db, false);
      expect(first.changed).toBe(true);
      const [row] = await db
        .select()
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, student.id));
      const second = await recomputeStudent(student.id, asOf, db, false);
      expect(second).toMatchObject({ changed: false, inputHash: first.inputHash });
      const [same] = await db
        .select()
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, student.id));
      expect(same?.computedAt).toEqual(row?.computedAt);
      await db.insert(schema.semesterResult).values({
        studentId: student.id,
        semesterNo: 1,
        sessionId: (await makeSession(db)).id,
        sgpa: "8",
        updatedBy: user.id,
      });
      const third = await recomputeStudent(student.id, asOf, db, false);
      expect(third.changed).toBe(true);
      expect(third.inputHash).not.toBe(first.inputHash);
      const [active] = await db
        .select()
        .from(schema.scoringConfigVersion)
        .where(eq(schema.scoringConfigVersion.status, "active"));
      await db
        .update(schema.scoringConfigVersion)
        .set({ status: "retired" })
        .where(eq(schema.scoringConfigVersion.id, active!.id));
      await db
        .insert(schema.scoringConfigVersion)
        .values({ version: 2, status: "active", config: DEFAULT_SCORING_CONFIG_V1 });
      expect((await recomputeStudent(student.id, asOf, db, false)).changed).toBe(true);
    }));

  it("debounces student and rank jobs and exposes the full-run updating flag", () =>
    withRollback(async (db) => {
      const { student } = await setup(db);
      expect(recomputeAllJob.schedule).toEqual({ cron: "30 2 * * *", data: {} });
      const studentJobId = await enqueueStudentRecompute(student.id, db);
      expect(studentJobId).toBeTruthy();
      const rankJobId = await enqueueRanks(db);
      expect(rankJobId).toBeTruthy();
      const rows = await db.execute<{ name: string; delay_seconds: number }>(sql`
        SELECT name, extract(epoch FROM (start_after - now()))::int AS delay_seconds
        FROM pgboss.job WHERE id IN (${studentJobId}, ${rankJobId})
      `);
      expect(
        rows.rows.find((row) => row.name === "readiness.recompute.student")?.delay_seconds,
      ).toBeGreaterThan(45);
      expect(
        rows.rows.find((row) => row.name === "readiness.ranks")?.delay_seconds,
      ).toBeGreaterThan(285);
      expect(await scoresUpdating(db)).toBe(false);
      await transactionQueue(db).send("readiness.recompute.all", {
        configVersionId: (
          await db
            .select({ id: schema.scoringConfigVersion.id })
            .from(schema.scoringConfigVersion)
            .where(eq(schema.scoringConfigVersion.status, "active"))
        )[0]!.id,
      });
      expect(await scoresUpdating(db)).toBe(true);
    }));

  it("uses competition ranks across batch, campus, MSOT and year; excludes inactive students", () =>
    withRollback(async (db) => {
      const { campus, batch, student } = await setup(db);
      const otherCampus = await makeCampus(db);
      const otherBatch = await makeBatch(db, otherCampus.id);
      const session = await makeSession(db, { isCurrent: true });
      await db.insert(schema.batchSessionYear).values([
        { batchId: batch.id, sessionId: session.id, yearOfStudy: 2 },
        { batchId: otherBatch.id, sessionId: session.id, yearOfStudy: 2 },
      ]);
      const second = await makeStudent(db, campus.id, { status: "active" });
      const third = await makeStudent(db, campus.id, { status: "active" });
      const fourth = await makeStudent(db, otherCampus.id, { status: "active" });
      const inactive = await makeStudent(db, campus.id, { status: "inactive" });
      for (const row of [second, third, fourth, inactive])
        await db.insert(schema.enrolment).values({
          studentId: row.id,
          batchId: row.id === fourth.id ? otherBatch.id : batch.id,
          startsOn: "2026-01-01",
          reason: "admission",
          isActive: true,
        });
      const [config] = await db
        .select()
        .from(schema.scoringConfigVersion)
        .where(eq(schema.scoringConfigVersion.status, "active"));
      const scores = [80, 80, 70, 90, 100];
      for (const [index, row] of [student, second, third, fourth, inactive].entries()) {
        await db.insert(schema.readinessScoreCurrent).values({
          studentId: row.id,
          configVersionId: config!.id,
          total: scores[index]!.toFixed(1),
          academics: "0",
          dsa: "0",
          projectsGithub: "0",
          openSource: "0",
          hackathons: "0",
          category: "Ready",
          explanation: {},
          inputHash: randomUUID(),
        });
      }
      expect(await recomputeRanks(db)).toBe(5);
      const rows = await db.select().from(schema.readinessScoreCurrent);
      const byId = (id: string) => rows.find((row) => row.studentId === id)!;
      expect(byId(fourth.id)).toMatchObject({ msotRank: 1, msotSize: 4, msotYearRank: 1 });
      expect(byId(student.id)).toMatchObject({
        batchRank: 1,
        batchSize: 3,
        campusRank: 1,
        campusSize: 3,
        msotRank: 2,
        msotYearRank: 2,
      });
      expect(byId(second.id)).toMatchObject({ batchRank: 1, msotRank: 2, msotYearRank: 2 });
      expect(byId(third.id)).toMatchObject({ batchRank: 3, msotRank: 4, msotYearRank: 4 });
      expect(byId(inactive.id)).toMatchObject({
        batchRank: null,
        campusRank: null,
        msotRank: null,
        msotYearRank: null,
      });
    }));
});
