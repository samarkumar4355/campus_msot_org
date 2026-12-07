import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { makeExternalAccount } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { scopeFor, type ActionRuntimeDeps, type Viewer } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { administrativeLeaderboard, rankingsQuery } from "../dal";
import { executeCsvExport, LEETCODE_RANKING_EXPORT, parseExportSearchParams } from "../exports";
import { getOwnNotifications } from "../notifications";
import { clearStudentRecomputes, queuedStudentRecomputes } from "../scoring/test-queue";
import { getVerificationDetail, listVerification } from "../verification";
import {
  getOwnManualStats,
  reviewManualStatsAction,
  runManualStatsMaintenance,
  submitManualStatsAction,
} from "./index";

function deps(db: Executor, viewer: Viewer): ActionRuntimeDeps {
  return { db, getViewer: () => Promise.resolve(viewer) };
}

async function linkedAccount(
  db: Executor,
  studentId: string,
  platform: "leetcode" | "codechef" | "gfg",
) {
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
  const handle = `test-${platform}-handle`;
  const host = platform === "gfg" ? "geeksforgeeks.org/user" : `${platform}.com`;
  return makeExternalAccount(db, studentId, {
    platform,
    handle,
    handleNormalized: handle,
    profileUrl: `https://${host}/${handle}`,
  });
}

describe("manual platform stats", () => {
  it("submits, queues, verifies and keeps later pending values out of current metrics", () =>
    withRollback(async (db) => {
      const { fixtures } = await seedAuthzFixtures(db);
      const studentId = fixtures.stuG1.studentId!;
      const account = await linkedAccount(db, studentId, "leetcode");
      const own = deps(db, fixtures.stuG1.viewer);
      const admin = deps(db, fixtures.caG.viewer);
      const payload = {
        platform: "leetcode",
        easy: 11,
        medium: 7,
        hard: 3,
        contestRating: 1810,
        contestsAttended: 5,
        badge: "Knight",
      } as const;
      const submission = await submitManualStatsAction(payload, own);
      const [stored] = await db
        .select()
        .from(schema.manualStatSubmission)
        .where(eq(schema.manualStatSubmission.id, submission.id));
      expect(stored).toMatchObject({
        evidenceUrl: account.profileUrl,
        status: "pending",
        payload,
      });
      expect(
        await db
          .select()
          .from(schema.codingMetricsCurrent)
          .where(
            and(
              eq(schema.codingMetricsCurrent.studentId, studentId),
              eq(schema.codingMetricsCurrent.platform, "leetcode"),
            ),
          ),
      ).toEqual([]);

      const reviewScope = await scopeFor(fixtures.caG.viewer, "manual_stats", "read", { db });
      const queue = await listVerification(reviewScope, { kind: "platform_stats" }, db);
      expect(queue).toHaveLength(1);
      expect(queue[0]).toMatchObject({ id: submission.id, title: "LeetCode stats" });
      await expect(
        listVerification(
          reviewScope,
          { kind: "platform_stats", batch: fixtures.stuJ1.batchId! },
          db,
        ),
      ).rejects.toMatchObject({ name: "NotFoundError" });
      const detail = await getVerificationDetail(reviewScope, "platform_stats", submission.id, db);
      expect(detail.details).toMatchObject({ easy: 11, evidenceUrl: account.profileUrl });

      await expect(
        reviewManualStatsAction(
          { id: submission.id, version: 1, decision: "verified" },
          deps(db, fixtures.caJ.viewer),
        ),
      ).rejects.toMatchObject({ name: "NotFoundError" });

      await clearStudentRecomputes(db, studentId);
      await reviewManualStatsAction({ id: submission.id, version: 1, decision: "verified" }, admin);
      expect(await queuedStudentRecomputes(db, studentId)).toBe(1);
      const [metrics] = await db
        .select()
        .from(schema.codingMetricsCurrent)
        .where(
          and(
            eq(schema.codingMetricsCurrent.studentId, studentId),
            eq(schema.codingMetricsCurrent.platform, "leetcode"),
          ),
        );
      expect(metrics).toMatchObject({
        source: "manual",
        verifiedBy: fixtures.caG.userId,
        solvedTotal: 21,
        solvedEasy: 11,
        solvedMedium: 7,
        solvedHard: 3,
        problemPoints: 34,
        rating: 1810,
        contestsCount: 5,
        globalRank: null,
        streakCurrent: null,
        streakMax: null,
      });
      expect(metrics?.fieldAvailability).toMatchObject({
        globalRank: "not_available",
        streakCurrent: "not_available",
        streakMax: "not_available",
        submissionCalendar: "not_available",
      });
      const [syncState] = await db
        .select()
        .from(schema.platformSyncState)
        .where(eq(schema.platformSyncState.externalAccountId, account.id));
      expect(syncState?.status).toBe("manual_verified");

      const rankingScope = await scopeFor(fixtures.caG.viewer, "leaderboards", "read", { db });
      const ranking = await administrativeLeaderboard(
        rankingScope,
        "leetcode",
        rankingsQuery("leetcode", { batchId: fixtures.stuG1.batchId! }),
        db,
      );
      const rankedStudent = ranking.rows.find((row) => row.studentId === studentId);
      expect(rankedStudent).toMatchObject({
        state: "manual_verified",
        solvedTotal: 21,
        problemPoints: 34,
      });
      const exportParams = parseExportSearchParams(
        LEETCODE_RANKING_EXPORT.list,
        new URLSearchParams(`batchId=${fixtures.stuG1.batchId!}`),
      );
      const exported = await executeCsvExport(
        LEETCODE_RANKING_EXPORT,
        rankingScope,
        exportParams,
        db,
      );
      const csv = new TextDecoder().decode(await new Response(exported.stream).arrayBuffer());
      expect(csv).toContain(rankedStudent!.name);
      expect(csv).toContain(account.profileUrl);
      expect(csv).toContain(",21,11,7,3,34,1810,5,Knight,");

      await submitManualStatsAction(
        { platform: "leetcode", easy: 900, medium: 800, hard: 700 },
        own,
      );
      const [unchanged] = await db
        .select()
        .from(schema.codingMetricsCurrent)
        .where(
          and(
            eq(schema.codingMetricsCurrent.studentId, studentId),
            eq(schema.codingMetricsCurrent.platform, "leetcode"),
          ),
        );
      expect(unchanged?.solvedTotal).toBe(21);
      const selfScope = await scopeFor(fixtures.stuG1.viewer, "manual_stats", "read", { db });
      expect((await getOwnManualStats(selfScope, db))[0]?.pending).toMatchObject({ easy: 900 });
    }));

  it("rejects with a reason and notifies without creating current metrics", () =>
    withRollback(async (db) => {
      const { fixtures } = await seedAuthzFixtures(db);
      const studentId = fixtures.stuG1.studentId!;
      await linkedAccount(db, studentId, "gfg");
      const submission = await submitManualStatsAction(
        { platform: "gfg", solved: 51 },
        deps(db, fixtures.stuG1.viewer),
      );
      await reviewManualStatsAction(
        {
          id: submission.id,
          version: 1,
          decision: "rejected",
          studentReason: "The public profile shows a different total.",
        },
        deps(db, fixtures.caG.viewer),
      );
      const [stored] = await db
        .select()
        .from(schema.manualStatSubmission)
        .where(eq(schema.manualStatSubmission.id, submission.id));
      expect(stored).toMatchObject({
        status: "rejected",
        reason: "The public profile shows a different total.",
        reviewedBy: fixtures.caG.userId,
      });
      expect(
        await db
          .select()
          .from(schema.codingMetricsCurrent)
          .where(
            and(
              eq(schema.codingMetricsCurrent.studentId, studentId),
              eq(schema.codingMetricsCurrent.platform, "gfg"),
            ),
          ),
      ).toEqual([]);
      const scope = await scopeFor(fixtures.stuG1.viewer, "profile", "read", { db });
      const notices = await getOwnNotifications(scope, 1, db);
      expect(notices.items[0]?.payload.message).toContain("different total");
    }));

  it("uses the manual-day setting for stale state and deduplicates monthly reminders", () =>
    withRollback(async (db) => {
      const { fixtures } = await seedAuthzFixtures(db);
      const studentId = fixtures.stuG1.studentId!;
      const account = await linkedAccount(db, studentId, "codechef");
      const submission = await submitManualStatsAction(
        { platform: "codechef", rating: 1750, highest: 1820, contests: 12, solved: 200, stars: 3 },
        deps(db, fixtures.stuG1.viewer),
      );
      await reviewManualStatsAction(
        { id: submission.id, version: 1, decision: "verified" },
        deps(db, fixtures.caG.viewer),
      );
      const now = new Date("2026-11-30T06:00:00.000Z");
      const verifiedAt = new Date(now.getTime() - 46 * 86_400_000);
      await db
        .update(schema.codingMetricsCurrent)
        .set({ asOf: verifiedAt })
        .where(
          and(
            eq(schema.codingMetricsCurrent.studentId, studentId),
            eq(schema.codingMetricsCurrent.platform, "codechef"),
          ),
        );
      await db
        .update(schema.platformSyncState)
        .set({ lastSuccessAt: verifiedAt })
        .where(eq(schema.platformSyncState.externalAccountId, account.id));
      expect(await runManualStatsMaintenance(db, now)).toEqual({
        markedStale: 1,
        remindersCreated: 1,
      });
      expect(await runManualStatsMaintenance(db, now)).toEqual({
        markedStale: 0,
        remindersCreated: 0,
      });
      const [state] = await db
        .select()
        .from(schema.platformSyncState)
        .where(eq(schema.platformSyncState.externalAccountId, account.id));
      expect(state?.status).toBe("stale");
      const rankingScope = await scopeFor(fixtures.caG.viewer, "leaderboards", "read", { db });
      const ranking = await administrativeLeaderboard(
        rankingScope,
        "codechef",
        rankingsQuery("codechef", { batchId: fixtures.stuG1.batchId! }),
        db,
      );
      expect(ranking.rows.find((row) => row.studentId === studentId)).toMatchObject({
        state: "stale",
        rating: 1750,
      });
      const reminders = await db
        .select()
        .from(schema.notification)
        .where(eq(schema.notification.kind, "manual_stats.reminder"));
      expect(reminders).toHaveLength(1);
      expect(reminders[0]?.payload).toMatchObject({
        message: "Your CodeChef stats were last verified 46 days ago.",
      });
    }));
});
