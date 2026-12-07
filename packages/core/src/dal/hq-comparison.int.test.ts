import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { makeStudent } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { makeAnalyticsFixture as fixture } from "../../test/analytics-fixture";
import { ForbiddenError, scopeFor, ValidationError } from "../authz";
import { getAnalyticsOptions } from "./analytics-scope";
import { getHqComparison, getHqSnapshotTrends } from "./hq-comparison";

describe("HQ aggregate comparison", () => {
  it("honours the existing non-archived HQ selector contract for inactive campuses", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      const inactive = f.auth.campuses.inactive;
      await makeStudent(db, inactive.id, { status: "active" });
      const options = await getAnalyticsOptions(f.hq, db);
      expect(options.campuses.some((row) => row.id === inactive.id)).toBe(true);
      expect((await getHqComparison(f.hq, { campusId: inactive.id }, db))[0]?.students).toBe(1);
    }));
  it("matches every golden column without fetching personal records; keeps empty campuses explicit", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      const rows = await getHqComparison(f.hq, { campusId: f.campus.id }, db);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        campusId: f.campus.id,
        students: 3,
        activationPct: 66.7,
        profilePct: 33.3,
        readiness: 60,
        ready: 1,
        almost: 0,
        needsWork: 1,
        unscored: 1,
        leetcodeMedian: 200,
        codeforcesMedian: 1200,
        prsOpen: 1,
        prsMerged: 1,
        prsClosed: 1,
        contributorsPct: 33.3,
        verifiedProjects: 1,
        hackathonPoints: 9,
        liveOpportunities: 1,
        verificationBacklog: 1,
        cgpa: 7,
        backlogsPct: 50,
      });
      expect(rows[0]?.platforms.find((row) => row.platform === "leetcode")).toEqual({
        platform: "leetcode",
        linked: 2,
        percent: 66.7,
      });
      const serialized = JSON.stringify(rows);
      for (const forbidden of [
        f.alice.id,
        f.bob.id,
        f.alice.fullName,
        f.alice.officialEmail,
        f.alice.rollNo,
        "studentId",
        "fullName",
        "officialEmail",
        "privateNote",
        "attendancePct",
      ])
        expect(serialized).not.toContain(forbidden);
      const [empty] = await getHqComparison(f.hq, { campusId: f.empty.id }, db);
      expect(empty).toMatchObject({
        students: 0,
        readiness: null,
        activationPct: null,
        cgpa: null,
        leetcodeMedian: null,
        hackathonPoints: 0,
        liveOpportunities: 0,
      });
    }));
  it("honours cohort, session/year, platform, category and inclusive IST dates", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      const filters = {
        campusId: f.campus.id,
        sessionId: f.session.id,
        year: 2,
        batchId: f.batch.id,
        sectionId: f.section.id,
        category: "Ready" as const,
        platform: "github" as const,
        from: "2026-11-20",
        to: "2026-11-20",
      };
      const [row] = await getHqComparison(f.hq, filters, db);
      expect(row).toMatchObject({
        students: 1,
        readiness: 80,
        leetcodeMedian: 100,
        cgpa: 8,
        prsOpen: 1,
      });
      expect((await getHqComparison(f.hq, { ...filters, year: 3 }, db))[0]?.students).toBe(0);
      expect(
        (
          await getHqComparison(
            f.hq,
            { campusId: f.campus.id, from: "2026-11-21", to: "2026-11-21" },
            db,
          )
        )[0],
      ).toMatchObject({ students: 3, leetcodeMedian: null, prsOpen: 0, verifiedProjects: 0 });
      await expect(
        getHqComparison(f.hq, { from: "2026-12-01", to: "2026-11-01" }, db),
      ).rejects.toBeInstanceOf(ValidationError);
      const options = await getAnalyticsOptions(f.hq, db);
      expect(options.sections).toContainEqual({
        id: f.section.id,
        label: f.section.code,
        batchId: f.batch.id,
      });
    }));
  it("reads immutable historical campus/cohort scores, excludes hidden snapshots and filters dates", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      expect(
        await getHqSnapshotTrends(
          f.hq,
          { campusId: f.campus.id, sessionId: f.session.id, year: 2, sectionId: f.section.id },
          db,
        ),
      ).toEqual([
        {
          snapshotId: f.snapshot.id,
          snapshot: "2098-Q1",
          campusId: f.campus.id,
          campus: f.campus.name,
          configVersionId: f.config.id,
          count: 1,
          average: 75,
          ready: 0,
          almost: 1,
          needsWork: 0,
        },
      ]);
      expect(
        await getHqSnapshotTrends(f.hq, { campusId: f.campus.id, from: "2026-11-21" }, db),
      ).toEqual([]);
      await db
        .update(schema.readinessSnapshot)
        .set({ hiddenAt: new Date(), hiddenBy: f.auth.fixtures.sa.viewer.userId })
        .where(eq(schema.readinessSnapshot.id, f.snapshot.id));
      expect(await getHqSnapshotTrends(f.hq, { campusId: f.campus.id }, db)).toEqual([]);
    }));
  it("denies campus admins, presidents, members and anonymous scopes before querying aggregate data", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      for (const actor of ["caG", "presG", "caJ", "stuG1", "anon"] as const) {
        const scope = await scopeFor(
          f.auth.fixtures[actor].viewer,
          actor === "anon" ? "public" : actor.startsWith("stu") ? "directory" : "reports",
          "read",
          { db },
        );
        await expect(getHqComparison(scope, {}, db)).rejects.toBeInstanceOf(ForbiddenError);
        await expect(getHqSnapshotTrends(scope, {}, db)).rejects.toBeInstanceOf(ForbiddenError);
      }
    }));
});
