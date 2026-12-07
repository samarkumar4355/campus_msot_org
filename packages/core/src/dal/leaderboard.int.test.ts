import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { makeExternalAccount, makeStudent } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";
import { CODING_METRIC_KEYS, type CodingMetrics } from "@campus-msot/integrations";

import { ForbiddenError, scopeFor } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { executeCsvExport, LEETCODE_RANKING_EXPORT, parseExportSearchParams } from "../exports";
import { listOssLeaderboard } from "../oss";
import { setSetting } from "../settings";
import { recordAdapterResult } from "../sync";
import {
  administrativeLeaderboard,
  leaderboard,
  listRankingRows,
  programmingQuery,
  rankingsQuery,
  type ProgrammingPlatform,
} from "./leaderboard";

async function accountFor(db: Executor, studentId: string, platform: ProgrammingPlatform) {
  const [existing] = await db
    .select()
    .from(schema.externalAccount)
    .where(
      and(
        eq(schema.externalAccount.studentId, studentId),
        eq(schema.externalAccount.platform, platform),
        eq(schema.externalAccount.active, true),
      ),
    );
  if (existing) return existing;
  const handle = `leaderboard-${studentId}-${platform}`;
  return makeExternalAccount(db, studentId, {
    platform,
    handle,
    handleNormalized: handle,
    profileUrl: `https://example.test/${platform}/${handle}`,
  });
}

async function metric(
  db: Executor,
  studentId: string,
  platform: ProgrammingPlatform,
  values: Partial<typeof schema.codingMetricsCurrent.$inferInsert>,
) {
  const account = await accountFor(db, studentId, platform);
  const now = new Date("2026-11-30T06:00:00.000Z");
  await db
    .insert(schema.codingMetricsCurrent)
    .values({ studentId, platform, source: "api", asOf: now, ...values })
    .onConflictDoUpdate({
      target: [schema.codingMetricsCurrent.studentId, schema.codingMetricsCurrent.platform],
      set: { source: "api", asOf: now, ...values },
    });
  await db
    .insert(schema.platformSyncState)
    .values({ externalAccountId: account.id, status: "ok", lastSuccessAt: now })
    .onConflictDoUpdate({
      target: schema.platformSyncState.externalAccountId,
      set: { status: "ok", lastSuccessAt: now },
    });
}

describe("student programming leaderboard", () => {
  it("honors HQ and student field narrowing in programming and OSS payloads and filters", () =>
    withRollback(async (db) => {
      const { fixtures } = await seedAuthzFixtures(db);
      if (!fixtures.stuG2.viewer.authenticated) throw new Error("Expected member fixture.");
      const ownId = fixtures.stuG1.studentId!;
      await metric(db, ownId, "leetcode", { rating: 2711, problemPoints: 12345 });
      const scope = await scopeFor(fixtures.stuG1.viewer, "leaderboards", "read", { db });
      await setSetting(db, "privacy.fieldAudience", {
        "student.fullName": "super_admin",
        "student_profile.profileSlug": "super_admin",
        "coding_metrics_current.rating": "super_admin",
        "coding_metrics_current.problemPoints": "super_admin",
      });
      await db.insert(schema.fieldVisibilityOverride).values({
        studentId: ownId,
        fieldKey: "external_account.handle",
        audience: "super_admin",
      });
      const data = await leaderboard(scope, "leetcode", programmingQuery("leetcode", {}), db);
      expect(data.ownRow).toMatchObject({
        name: "Student",
        profileSlug: null,
        handle: null,
        rating: null,
        problemPoints: null,
        rank: null,
      });
      const filtered = await leaderboard(
        scope,
        "leetcode",
        programmingQuery("leetcode", { minRating: "2700" }),
        db,
      );
      expect(filtered.rows).toEqual([]);
      const named = await leaderboard(
        scope,
        "leetcode",
        programmingQuery("leetcode", { name: fixtures.stuG2.viewer.name }),
        db,
      );
      expect(named.rows).toEqual([]);
      const ossScope = await scopeFor(fixtures.stuG1.viewer, "open_source", "read", { db });
      const ossRows = await listOssLeaderboard(ossScope, {}, db);
      expect(ossRows.every((row) => row.name === "Student" && row.profileSlug === null)).toBe(true);
    }));

  it("ranks one scoped cohort with competition ties, NULL unranked and not-linked last", () =>
    withRollback(async (db) => {
      const { fixtures, campuses } = await seedAuthzFixtures(db);
      const batchId = fixtures.stuG1.batchId!;
      const high = await makeStudent(db, campuses.G.id, {
        status: "active",
        fullName: "TEST High",
      });
      const low = await makeStudent(db, campuses.G.id, {
        status: "active",
        fullName: "TEST Low",
      });
      const notLinked = await makeStudent(db, campuses.G.id, {
        status: "active",
        fullName: "TEST Not Linked",
      });
      for (const student of [high, low, notLinked])
        await db.insert(schema.enrolment).values({
          studentId: student.id,
          batchId,
          startsOn: "2026-07-01",
          isActive: true,
          reason: "admission",
        });
      await metric(db, high.id, "leetcode", {
        problemPoints: 120,
        rating: 1600,
        solvedTotal: 60,
      });
      for (const id of [fixtures.stuG1.studentId!, fixtures.stuG2.studentId!])
        await metric(db, id, "leetcode", {
          problemPoints: 90,
          rating: 1500,
          solvedTotal: 40,
        });
      await metric(db, low.id, "leetcode", {
        problemPoints: 30,
        rating: 1200,
        solvedTotal: 10,
      });
      const scope = await scopeFor(fixtures.stuG1.viewer, "leaderboards", "read", {
        db,
        studentContext: true,
      });
      const data = await leaderboard(scope, "leetcode", programmingQuery("leetcode", {}), db);
      expect(data.ownRow.rank).toBe(2);
      const peerTie = data.rows.find((row) => row.studentId === fixtures.stuG2.studentId);
      expect(peerTie?.rank).toBe(2);
      expect(data.rows.find((row) => row.studentId === low.id)?.rank).toBe(4);
      expect(data.rows.at(-1)).toMatchObject({
        studentId: notLinked.id,
        rank: null,
        state: "not_linked",
      });
      expect(data.rows.map((row) => row.studentId)).not.toContain(fixtures.stuG3.studentId);
      expect(data.rows.map((row) => row.studentId)).not.toContain(fixtures.stuJ1.studentId);
      const tiedIds = [fixtures.stuG1.studentId!, fixtures.stuG2.studentId!].sort();
      expect(
        [data.ownRow, ...data.rows]
          .filter((row) => row.rank === 2)
          .map((row) => row.studentId)
          .sort(),
      ).toEqual(tiedIds);
      expect(data.scopeKind).toBe("cohort");
      expect(data.scopeCount).toBeGreaterThanOrEqual(5);
    }));

  it("uses independent platform defaults, preserves genuine zero and ignores scope tampering", () =>
    withRollback(async (db) => {
      const { fixtures, campuses } = await seedAuthzFixtures(db);
      const ownId = fixtures.stuG1.studentId!;
      const codeforcesAccount = await accountFor(db, ownId, "codeforces");
      const apiMetrics: Partial<CodingMetrics> = {
        rating: 0,
        maxRating: 0,
        solvedTotal: 0,
        contestsCount: 0,
      };
      const availability = Object.fromEntries(
        CODING_METRIC_KEYS.map((key) => [key, key in apiMetrics ? "ok" : "not_available"]),
      ) as Record<keyof CodingMetrics, "ok" | "not_available">;
      await recordAdapterResult(db, {
        externalAccountId: codeforcesAccount.id,
        result: {
          ok: true,
          data: apiMetrics,
          availability,
          fetchedAt: new Date("2026-11-30T06:00:00.000Z"),
        },
        adapterVersion: "phase-14-audit",
        now: new Date("2026-11-30T06:00:00.000Z"),
      });
      await metric(db, ownId, "codechef", {
        rating: 1700,
        maxRating: 1800,
        stars: 3,
        solvedTotal: null,
      });
      const tampered = programmingQuery("leetcode", {
        campusId: campuses.J.id,
        batchId: fixtures.stuJ1.batchId!,
        pageSize: "100",
      });
      expect(tampered).toMatchObject({ pageSize: 50, filters: {} });
      const scope = await scopeFor(fixtures.stuG1.viewer, "leaderboards", "read", {
        db,
        studentContext: true,
      });
      const codeforces = await leaderboard(
        scope,
        "codeforces",
        programmingQuery("codeforces", {}),
        db,
      );
      expect(codeforces.query.sort.key).toBe("rating");
      expect(codeforces.ownRow).toMatchObject({ rating: 0, solvedTotal: 0, contestsCount: 0 });
      const [storedApiMetric] = await db
        .select({ source: schema.codingMetricsCurrent.source })
        .from(schema.codingMetricsCurrent)
        .where(
          and(
            eq(schema.codingMetricsCurrent.studentId, ownId),
            eq(schema.codingMetricsCurrent.platform, "codeforces"),
          ),
        );
      expect(storedApiMetric?.source).toBe("api");
      const codechef = await leaderboard(scope, "codechef", programmingQuery("codechef", {}), db);
      expect(codechef.query.sort.key).toBe("rating");
      expect(codechef.ownRow).toMatchObject({ rating: 1700, solvedTotal: null });
    }));

  it("honours the configured campus and all-student scope while retaining active-only DS-4", () =>
    withRollback(async (db) => {
      const { fixtures } = await seedAuthzFixtures(db);
      await db
        .update(schema.student)
        .set({ status: "graduated" })
        .where(eq(schema.student.id, fixtures.stuG2.studentId!));
      const campusScope = await scopeFor(fixtures.stuG1.viewer, "leaderboards", "read", {
        db,
        studentContext: true,
        settings: { "leaderboard.studentScope": "campus" },
      });
      const campus = await leaderboard(
        campusScope,
        "leetcode",
        programmingQuery("leetcode", {}),
        db,
      );
      expect(campus.scopeKind).toBe("campus");
      expect(campus.rows.map((row) => row.studentId)).toContain(fixtures.stuG3.studentId);
      expect(campus.rows.map((row) => row.studentId)).not.toContain(fixtures.stuG2.studentId);
      const allScope = await scopeFor(fixtures.stuG1.viewer, "leaderboards", "read", {
        db,
        studentContext: true,
        settings: { "leaderboard.studentScope": "all" },
      });
      const all = await leaderboard(allScope, "leetcode", programmingQuery("leetcode", {}), db);
      expect(all.scopeKind).toBe("all");
      expect(all.rows.map((row) => row.studentId)).toContain(fixtures.stuJ1.studentId);
    }));
});

describe("administrative programming rankings", () => {
  it("enforces campus scope and lets HQ narrow by campus and batch", () =>
    withRollback(async (db) => {
      const { fixtures, campuses } = await seedAuthzFixtures(db);
      for (const fixture of [fixtures.stuG1, fixtures.stuG3, fixtures.stuJ1]) {
        await metric(db, fixture.studentId!, "codeforces", {
          rating: fixture === fixtures.stuJ1 ? 1900 : 1500,
          maxRating: fixture === fixtures.stuJ1 ? 2000 : 1600,
        });
      }
      const adminScope = await scopeFor(fixtures.caG.viewer, "leaderboards", "read", { db });
      const admin = await administrativeLeaderboard(
        adminScope,
        "codeforces",
        rankingsQuery("codeforces", {}),
        db,
      );
      expect(admin.rows.length).toBeGreaterThan(0);
      expect(new Set(admin.rows.map((row) => row.campusId))).toEqual(new Set([campuses.G.id]));
      await expect(
        administrativeLeaderboard(
          adminScope,
          "codeforces",
          rankingsQuery("codeforces", { campusId: campuses.J.id }),
          db,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      const hqScope = await scopeFor(fixtures.sa.viewer, "leaderboards", "read", { db });
      const hq = await administrativeLeaderboard(
        hqScope,
        "codeforces",
        rankingsQuery("codeforces", {
          campusId: campuses.G.id,
          batchId: fixtures.stuG1.batchId!,
        }),
        db,
      );
      expect(hq.rows.length).toBeGreaterThan(0);
      expect(hq.rows.every((row) => row.campusId === campuses.G.id)).toBe(true);
      expect(hq.rows.every((row) => row.batchId === fixtures.stuG1.batchId)).toBe(true);
    }));

  it("returns the full filtered export set regardless of requested page", () =>
    withRollback(async (db) => {
      const { fixtures, campuses } = await seedAuthzFixtures(db);
      const batchId = fixtures.stuG1.batchId!;
      for (let index = 0; index < 55; index += 1) {
        const student = await makeStudent(db, campuses.G.id, {
          status: "active",
          fullName: `TEST Export Ranking ${String(index).padStart(2, "0")}`,
        });
        await db.insert(schema.enrolment).values({
          studentId: student.id,
          batchId,
          startsOn: "2026-07-01",
          isActive: true,
          reason: "admission",
        });
        await metric(db, student.id, "leetcode", {
          solvedEasy: index,
          solvedMedium: 0,
          solvedHard: 0,
          solvedTotal: index,
          problemPoints: index,
        });
      }
      const scope = await scopeFor(fixtures.caG.viewer, "leaderboards", "read", { db });
      const query = rankingsQuery("leetcode", {
        name: "TEST Export Ranking",
        batchId,
        page: "2",
      });
      const page = await administrativeLeaderboard(scope, "leetcode", query, db);
      const exported = await listRankingRows(scope, "leetcode", query, db);
      expect(page.rows).toHaveLength(5);
      expect(page.filteredCount).toBe(55);
      expect(exported).toHaveLength(55);
      expect(new Set(exported.map((row) => row.studentId)).size).toBe(55);
      const parsed = parseExportSearchParams(
        LEETCODE_RANKING_EXPORT.list,
        new URLSearchParams(`name=TEST+Export+Ranking&batchId=${batchId}&page=2`),
      );
      const csv = await executeCsvExport(LEETCODE_RANKING_EXPORT, scope, parsed, db);
      expect(csv.rowCount).toBe(page.filteredCount);
    }));
});
