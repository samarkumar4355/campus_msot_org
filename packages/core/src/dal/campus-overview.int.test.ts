import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import {
  makeBatch,
  makeCampus,
  makeExternalAccount,
  makeStudent,
  makeUser,
} from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import {
  ANONYMOUS_VIEWER,
  ForbiddenError,
  scopeFor,
  type AuthenticatedViewer,
  type Scope,
} from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { EVENT_LIST, listAdminEventRows } from "../events";
import { STUDENT_LIST_DEFINITION } from "../list";
import { listAdminOpportunityRows, OPPORTUNITY_LIST } from "../opportunities";
import { DEFAULT_SCORING_CONFIG_V1 } from "../scoring/config";
import { setSetting } from "../settings";
import {
  getCampusOverview,
  getOverviewStudents,
  getOverviewProfiles,
  getOverviewReadiness,
  getOverviewCoding,
  getOverviewOss,
  getOverviewVerification,
  getOverviewSchedule,
  getOverviewFollowup,
  getOverviewActivity,
} from "./campus-overview";
import { listStudents } from "./students";

function viewer(
  userId: string,
  campusId: string,
  role: "staff" | "president" | "hq" = "staff",
): AuthenticatedViewer {
  return {
    authenticated: true,
    userId,
    name: "DEMO Overview Admin",
    email: "overview@staff.mirai.test",
    emailVerified: true,
    twoFactorEnabled: role === "hq",
    session: {
      id: "overview-session",
      createdAt: new Date(),
      lastActiveAt: new Date(),
      reauthAt: null,
    },
    grants:
      role === "hq"
        ? [{ id: "overview-grant", role: "super_admin", campusId: null, title: null }]
        : [
            {
              id: "overview-grant",
              role: "campus_admin",
              campusId,
              title: role === "president" ? "president" : "campus_manager",
            },
          ],
  };
}

async function fixture(db: Executor) {
  const campus = await makeCampus(db);
  const remoteCampus = await makeCampus(db);
  const emptyCampus = await makeCampus(db);
  const batch = await makeBatch(db, campus.id, { startYear: 2025, label: "DEMO Alpha" });
  const batch2 = await makeBatch(db, campus.id, { startYear: 2026, label: "DEMO Beta" });
  const remoteBatch = await makeBatch(db, remoteCampus.id);
  const user = await makeUser(db, { status: "active" });
  const alice = await makeStudent(db, campus.id, { status: "active", fullName: "DEMO Alice" });
  const bob = await makeStudent(db, campus.id, { status: "active", fullName: "DEMO Bob" });
  const cara = await makeStudent(db, campus.id, { status: "active", fullName: "DEMO Cara" });
  const invited = await makeStudent(db, campus.id, { status: "invited" });
  const inactive = await makeStudent(db, campus.id, { status: "inactive" });
  const graduated = await makeStudent(db, campus.id, { status: "graduated" });
  const remote = await makeStudent(db, remoteCampus.id, {
    status: "active",
    fullName: "DEMO Remote",
  });
  for (const [person, cohort] of [
    [alice, batch],
    [bob, batch],
    [cara, batch2],
    [invited, batch],
    [inactive, batch],
    [graduated, batch],
    [remote, remoteBatch],
  ] as const) {
    await db.insert(schema.enrolment).values({
      studentId: person.id,
      batchId: cohort.id,
      isActive: true,
      startsOn: "2026-07-01",
      reason: "admission",
    });
  }
  for (const person of [alice, cara, remote]) {
    await db.insert(schema.studentProfile).values({
      studentId: person.id,
      githubUrl: "https://github.com/demo-overview",
      linkedinUrl: "https://linkedin.com/in/demo-overview",
      resumeUrl: "https://example.test/resume",
    });
    await makeExternalAccount(db, person.id, { platform: "leetcode" });
  }
  await makeExternalAccount(db, alice.id, { platform: "github" });
  await makeExternalAccount(db, alice.id, { platform: "codeforces" });
  await makeExternalAccount(db, remote.id, { platform: "github" });
  await db.insert(schema.codingMetricsCurrent).values([
    {
      studentId: alice.id,
      platform: "leetcode",
      problemPoints: 100,
      rating: 1600,
      source: "api",
      asOf: new Date(),
    },
    {
      studentId: cara.id,
      platform: "leetcode",
      problemPoints: 200,
      rating: 1500,
      source: "api",
      asOf: new Date(),
    },
    {
      studentId: alice.id,
      platform: "codeforces",
      rating: 1200,
      maxRating: 1400,
      source: "api",
      asOf: new Date(),
    },
    {
      studentId: remote.id,
      platform: "leetcode",
      problemPoints: 9999,
      source: "api",
      asOf: new Date(),
    },
  ]);
  const [config] = await db
    .insert(schema.scoringConfigVersion)
    .values({ version: 9981, status: "draft", config: DEFAULT_SCORING_CONFIG_V1 })
    .returning();
  if (!config) throw new Error("Missing DEMO config");
  for (const [person, total, category] of [
    [alice, "80.0", "Ready"],
    [bob, "60.0", "Almost"],
    [cara, "40.0", "Needs Work"],
    [remote, "100.0", "Ready"],
  ] as const) {
    await db.insert(schema.readinessScoreCurrent).values({
      studentId: person.id,
      configVersionId: config.id,
      total,
      category,
      academics: "0",
      dsa: "0",
      projectsGithub: "0",
      openSource: "0",
      hackathons: "0",
      explanation: {},
      inputHash: "demo-overview",
    });
  }
  for (const [person, multiplier] of [
    [alice, 1],
    [remote, 100],
  ] as const) {
    await db.insert(schema.ossMetricsCurrent).values({
      studentId: person.id,
      totalQualifying: 6 * multiplier,
      open: multiplier,
      merged: 3 * multiplier,
      closedUnmerged: 2 * multiplier,
      reposCount: 1,
      orgsCount: 1,
      mergedExternalVerified: 0,
      asOf: new Date(),
    });
  }
  for (const [person, days, status] of [
    [alice, 8, "pending"],
    [bob, 2, "correction_pending"],
    [cara, 12, "verified"],
    [remote, 50, "pending"],
  ] as const) {
    await db.insert(schema.workItem).values({
      campusId: person.campusId,
      studentId: person.id,
      kind: "project",
      title: "DEMO overview work",
      status,
      submittedAt: new Date(Date.now() - days * 86400000),
    });
  }
  await db.insert(schema.workItem).values({
    campusId: campus.id,
    studentId: alice.id,
    kind: "project",
    title: "DEMO deleted work",
    status: "pending",
    submittedAt: new Date(Date.now() - 30 * 86400000),
    deletedAt: new Date(),
  });
  const [manualAccount] = await db
    .select()
    .from(schema.externalAccount)
    .where(sql`student_id = ${alice.id} AND platform = 'leetcode'`);
  if (!manualAccount) throw new Error("Missing DEMO LeetCode account");
  await db.insert(schema.manualStatSubmission).values({
    studentId: alice.id,
    externalAccountId: manualAccount.id,
    evidenceUrl: "https://example.test/stat-evidence",
    platform: "leetcode",
    payload: { platform: "leetcode", easy: 1, medium: 0, hard: 0 },
    status: "pending",
    createdAt: new Date(Date.now() - 10.5 * 86400000),
  });
  for (const person of [alice, remote]) {
    await db.insert(schema.event).values({
      campusId: person.campusId,
      slug: `demo-overview-${person.id}`,
      title: `DEMO Event ${person.fullName}`,
      descriptionMd: "DEMO synthetic event",
      registrationUrl: "https://example.test/event",
      category: "workshop",
      startsAt: new Date(Date.now() + 86400000),
      endsAt: new Date(Date.now() + 90000000),
      createdBy: user.id,
      updatedBy: user.id,
    });
    const [campusOpportunity] = await db
      .insert(schema.opportunity)
      .values({
        category: "internship",
        mode: "remote",
        isPaid: false,
        title: `DEMO Opportunity ${person.fullName}`,
        organiser: "DEMO",
        descriptionMd: "DEMO synthetic opportunity",
        applyUrl: "https://example.test/apply",
        deadlineTz: "Asia/Kolkata",
        deadlineAt: new Date(Date.now() + 3 * 86400000),
        ownerScope: "campus",
        ownerCampusId: person.campusId,
        publishStatus: "published",
        createdBy: user.id,
        updatedBy: user.id,
      })
      .returning();
    if (!campusOpportunity) throw new Error("Missing DEMO campus opportunity");
    await db
      .insert(schema.opportunityTargetCampus)
      .values({ opportunityId: campusOpportunity.id, campusId: person.campusId });
  }
  const [global] = await db
    .insert(schema.opportunity)
    .values({
      category: "hackathon",
      title: "DEMO Global Target",
      organiser: "DEMO",
      descriptionMd: "DEMO targeted opportunity",
      applyUrl: "https://example.test/apply",
      deadlineTz: "Asia/Kolkata",
      deadlineAt: new Date(Date.now() + 4 * 86400000),
      ownerScope: "global",
      publishStatus: "published",
      createdBy: user.id,
      updatedBy: user.id,
    })
    .returning();
  if (!global) throw new Error("Missing DEMO global opportunity");
  await db
    .insert(schema.opportunityTargetCampus)
    .values({ opportunityId: global.id, campusId: campus.id });
  await db.insert(schema.auditLog).values([
    {
      campusId: campus.id,
      action: "work.submit",
      entityType: "work_item",
      before: { privateNote: "must never leave DB" },
    },
    {
      campusId: remoteCampus.id,
      action: "academic.update",
      entityType: "academic_profile",
      after: { cgpa: "9.99" },
    },
    {
      campusId: campus.id,
      action: "student.update",
      entityType: "student",
      at: new Date(Date.now() - 31 * 86400000),
    },
  ]);
  const scope = await scopeFor(viewer(user.id, campus.id), "students", "read", { db });
  const hqScope = await scopeFor(viewer(user.id, campus.id, "hq"), "students", "read", { db });
  await db.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
  await db.execute(sql`SET CONSTRAINTS ALL DEFERRED`);
  return {
    campus,
    remoteCampus,
    emptyCampus,
    batch,
    batch2,
    user,
    alice,
    bob,
    cara,
    invited,
    scope,
    hqScope,
  };
}

describe("campus overview aggregate correctness and authorization", () => {
  it("computes every panel from local fixtures and gives HQ the identical selected-campus results", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      const data = await getCampusOverview(f.scope, undefined, db);
      expect(data.students).toEqual({ total: 6, active: 3, inactive: 1, invited: 1 });
      expect(data.profiles).toEqual({
        total: 4,
        complete: 2,
        percent: 50,
        missingGithub: 2,
        missingLinkedin: 2,
        missingResume: 2,
        missingLeetcode: 2,
      });
      expect(data.readiness).toEqual({
        average: 60,
        ready: 1,
        almost: 1,
        needsWork: 1,
        unscored: 0,
        batches: [
          {
            batchId: f.batch.id,
            label: "DEMO Alpha",
            ready: 1,
            almost: 1,
            needsWork: 0,
            unscored: 0,
          },
          {
            batchId: f.batch2.id,
            label: "DEMO Beta",
            ready: 0,
            almost: 0,
            needsWork: 1,
            unscored: 0,
          },
        ],
      });
      expect(data.coding.total).toBe(3);
      expect(data.coding.platforms.find((p) => p.platform === "leetcode")).toEqual({
        platform: "leetcode",
        linked: 2,
        percent: 66.7,
      });
      expect(data.coding.platforms.find((p) => p.platform === "github")).toEqual({
        platform: "github",
        linked: 1,
        percent: 33.3,
      });
      expect(data.coding.platforms.find((p) => p.platform === "hackerrank")).toEqual({
        platform: "hackerrank",
        linked: 0,
        percent: 0,
      });
      expect(data.coding.leaders.filter((row) => row.platform === "leetcode")).toEqual([
        {
          platform: "leetcode",
          batchId: f.batch.id,
          batchLabel: "DEMO Alpha",
          studentId: f.alice.id,
          name: "DEMO Alice",
          rank: 1,
          score: 100,
        },
        {
          platform: "leetcode",
          batchId: f.batch2.id,
          batchLabel: "DEMO Beta",
          studentId: f.cara.id,
          name: "DEMO Cara",
          rank: 1,
          score: 200,
        },
      ]);
      expect(data.oss).toEqual({
        open: 1,
        merged: 3,
        closed: 2,
        contributors: 1,
        synced: 1,
        pendingDisqualifications: null,
      });
      expect(data.verification).toEqual({ pending: 3, oldestDays: 10, olderThanSeven: 2 });
      expect(data.schedule.deadlines).toBe(2);
      expect(data.schedule.events).toBe(1);
      expect(data.schedule.opportunities.map((item) => item.title)).toEqual([
        "DEMO Opportunity DEMO Alice",
        "DEMO Global Target",
      ]);
      expect(data.schedule.upcomingEvents[0]?.title).toBe("DEMO Event DEMO Alice");
      expect(data.followup.count).toBe(2);
      expect(data.activity.count).toBe(1);
      expect(data.activity.recent[0]).toMatchObject({
        action: "work.submit",
        entityType: "work_item",
      });
      expect(JSON.stringify(data)).not.toMatch(/DEMO Remote|9\.99|privateNote|must never leave DB/);
      const hq = await getCampusOverview(f.hqScope, f.campus.id, db);
      expect(hq).toEqual(data);
      expect(f.hqScope.campusIds).toBe("all");
      const remote = await getCampusOverview(f.hqScope, f.remoteCampus.id, db);
      expect(remote.students.active).toBe(1);
      expect(remote.oss.merged).toBe(300);
      expect(remote.schedule.deadlines).toBe(1);
      expect(remote.activity.count).toBe(1);
      const queue = await import("../verification");
      expect((await queue.listVerification(f.scope, { status: "pending" }, db)).length).toBe(
        data.verification.pending,
      );
      expect(
        (
          await listStudents(
            f.scope,
            {
              ...STUDENT_LIST_DEFINITION.defaults(),
              filters: { platform: "leetcode", status: ["active"] },
            },
            db,
          )
        ).total,
      ).toBe(2);
      expect(
        (
          await listAdminEventRows(
            f.scope,
            { ...EVENT_LIST.defaults(), filters: { upcoming: true } },
            db,
          )
        ).length,
      ).toBe(data.schedule.events);
      expect(
        (
          await listAdminOpportunityRows(
            f.scope,
            {
              ...OPPORTUNITY_LIST.defaults(),
              filters: { status: "published", deadlineWithinDays: 7 },
            },
            db,
          )
        ).length,
      ).toBe(data.schedule.deadlines);
    }));

  it("issues exactly one SQL query per aggregate and rejects tampered campuses before querying", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      const execute = vi.spyOn(db, "execute");
      const aggregates = [
        getOverviewStudents,
        getOverviewProfiles,
        getOverviewReadiness,
        getOverviewCoding,
        getOverviewOss,
        getOverviewVerification,
        getOverviewSchedule,
        getOverviewFollowup,
        getOverviewActivity,
      ] as const;
      for (const aggregate of aggregates) {
        execute.mockClear();
        await aggregate(f.scope, f.campus.id, db);
        expect(execute).toHaveBeenCalledTimes(1);
        execute.mockClear();
        await expect(aggregate(f.scope, f.remoteCampus.id, db)).rejects.toBeInstanceOf(
          ForbiddenError,
        );
        expect(execute).not.toHaveBeenCalled();
      }
      execute.mockRestore();
      await expect(getCampusOverview(f.hqScope, undefined, db)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      await expect(getCampusOverview(f.scope, "invalid", db)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }));

  it("handles empty campuses and missing scores without inventing averages or percentages", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      const empty = await getCampusOverview(f.hqScope, f.emptyCampus.id, db);
      expect(empty.students).toEqual({ total: 0, active: 0, inactive: 0, invited: 0 });
      expect(empty.profiles.percent).toBeNull();
      expect(empty.readiness.average).toBeNull();
      expect(empty.readiness.batches).toEqual([]);
      expect(empty.coding.platforms).toHaveLength(6);
      expect(empty.coding.platforms.every((p) => p.linked === 0 && p.percent === null)).toBe(true);
      expect(empty.coding.leaders).toEqual([]);
      expect(empty.verification).toEqual({ pending: 0, oldestDays: null, olderThanSeven: 0 });
      expect(empty.schedule).toEqual({
        deadlines: 0,
        events: 0,
        opportunities: [],
        upcomingEvents: [],
      });
      expect(empty.followup.count).toBe(0);
      expect(empty.activity).toEqual({ count: 0, recent: [] });
      await db
        .delete(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, f.cara.id));
      const readiness = await getOverviewReadiness(f.scope, undefined, db);
      expect(readiness.average).toBe(70);
      expect(readiness.unscored).toBe(1);
      expect(readiness.batches[1]?.unscored).toBe(1);
    }));

  it("caps SQL top results at five per platform and batch, preserving ranks, ordering and campus boundaries", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      for (const points of [100, 200, 300, 400, 500, 600]) {
        const person = await makeStudent(db, f.campus.id, { status: "active" });
        await db.insert(schema.enrolment).values({
          studentId: person.id,
          batchId: f.batch.id,
          startsOn: "2026-07-01",
          isActive: true,
          reason: "admission",
        });
        await makeExternalAccount(db, person.id, { platform: "leetcode" });
        await db.insert(schema.codingMetricsCurrent).values({
          studentId: person.id,
          platform: "leetcode",
          problemPoints: points,
          source: "api",
          asOf: new Date(),
        });
      }
      const coding = await getOverviewCoding(f.scope, undefined, db);
      const rows = coding.leaders.filter(
        (row) => row.platform === "leetcode" && row.batchId === f.batch.id,
      );
      expect(rows.map((row) => row.score)).toEqual([600, 500, 400, 300, 200]);
      expect(rows.map((row) => row.rank)).toEqual([1, 2, 3, 4, 5]);
      await setSetting(db, "privacy.fieldAudience", {
        "coding_metrics_current.problemPoints": "super_admin",
      });
      expect(
        (await getOverviewCoding(f.scope, undefined, db)).leaders.some(
          (row) => row.platform === "leetcode",
        ),
      ).toBe(false);
      expect(
        (await getOverviewCoding(f.hqScope, f.campus.id, db)).leaders.filter(
          (row) => row.platform === "leetcode",
        ),
      ).toHaveLength(6);
    }));

  it("counts one follow-up per student and matches its roster filter for staff and President titles", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      const president = await scopeFor(
        viewer(f.user.id, f.campus.id, "president"),
        "students",
        "read",
        { db },
      );
      const countFor = async (scope: Scope): Promise<number> =>
        (await getOverviewFollowup(scope, undefined, db)).count;
      const rosterCount = async (scope: Scope): Promise<number> =>
        (
          await listStudents(
            scope,
            { ...STUDENT_LIST_DEFINITION.defaults(), filters: { needsFollowup: true } },
            db,
          )
        ).total;
      expect(await countFor(f.scope)).toBe(2);
      expect(await rosterCount(f.scope)).toBe(2);
      expect(await countFor(president)).toBe(2);
      await db.insert(schema.platformSyncState).values({
        externalAccountId: (
          await db
            .select()
            .from(schema.externalAccount)
            .where(eq(schema.externalAccount.studentId, f.cara.id))
        )[0]!.id,
        status: "fetch_failed",
      });
      expect(await countFor(f.scope)).toBe(3);
      expect(await rosterCount(f.scope)).toBe(3);
    }));

  it("detects 30-day inactivity and time-derived stale syncs without counting unrelated campus students", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      expect((await getOverviewFollowup(f.scope, undefined, db)).count).toBe(2);
      await db
        .update(schema.student)
        .set({ createdAt: new Date(Date.now() - 31 * 86400000) })
        .where(eq(schema.student.id, f.cara.id));
      await db
        .update(schema.workItem)
        .set({ submittedAt: new Date(Date.now() - 31 * 86400000) })
        .where(eq(schema.workItem.studentId, f.cara.id));
      expect((await getOverviewFollowup(f.scope, undefined, db)).count).toBe(3);
      await db
        .update(schema.student)
        .set({ createdAt: new Date() })
        .where(eq(schema.student.id, f.cara.id));
      await db
        .update(schema.codingMetricsCurrent)
        .set({ asOf: new Date(Date.now() - 46 * 86400000) })
        .where(eq(schema.codingMetricsCurrent.studentId, f.cara.id));
      expect((await getOverviewFollowup(f.scope, undefined, db)).count).toBe(3);
      await setSetting(db, "sync.stalenessThresholds", { apiHours: 72, manualDays: 60 });
      expect((await getOverviewFollowup(f.scope, undefined, db)).count).toBe(2);
    }));

  it("bounds activity and upcoming lists in SQL and excludes old, past, draft, untargeted and remote data", () =>
    withRollback(async (db) => {
      const f = await fixture(db);
      await db.insert(schema.auditLog).values(
        Array.from({ length: 12 }, () => ({
          campusId: f.campus.id,
          action: "student.update",
          entityType: "student",
          after: { officialEmail: "private@students.mirai.test" },
        })),
      );
      const activity = await getOverviewActivity(f.scope, undefined, db);
      expect(activity.count).toBe(13);
      expect(activity.recent).toHaveLength(8);
      expect(JSON.stringify(activity)).not.toContain("private@");
      await db.insert(schema.event).values(
        Array.from({ length: 6 }, (_, i) => ({
          campusId: f.campus.id,
          slug: `demo-overview-extra-${i}`,
          title: "DEMO Future",
          descriptionMd: "DEMO",
          registrationUrl: "https://example.test/event",
          category: "workshop" as const,
          startsAt: new Date(Date.now() + 86400000),
          endsAt: new Date(Date.now() + 90000000),
          createdBy: f.user.id,
          updatedBy: f.user.id,
        })),
      );
      await db.insert(schema.event).values({
        campusId: f.campus.id,
        slug: "demo-overview-past",
        title: "DEMO Past",
        descriptionMd: "DEMO",
        registrationUrl: "https://example.test/event",
        category: "workshop",
        startsAt: new Date(Date.now() - 2 * 86400000),
        endsAt: new Date(Date.now() - 86400000),
        createdBy: f.user.id,
        updatedBy: f.user.id,
      });
      const extra = await db.execute<{
        id: string;
        owner_scope: string;
      }>(sql`INSERT INTO opportunity (id, category, title, organiser, description_md, apply_url, deadline_tz, deadline_at, owner_scope, owner_campus_id, publish_status, created_by, updated_by)
      VALUES (gen_random_uuid(), 'hackathon', 'DEMO Draft', 'DEMO', 'DEMO', 'https://example.test/apply', 'Asia/Kolkata', now() + interval '1 day', 'campus', ${f.campus.id}, 'draft', ${f.user.id}, ${f.user.id}),
      (gen_random_uuid(), 'hackathon', 'DEMO Past', 'DEMO', 'DEMO', 'https://example.test/apply', 'Asia/Kolkata', now() - interval '1 day', 'campus', ${f.campus.id}, 'published', ${f.user.id}, ${f.user.id}),
      (gen_random_uuid(), 'hackathon', 'DEMO Remote Target', 'DEMO', 'DEMO', 'https://example.test/apply', 'Asia/Kolkata', now() + interval '1 day', 'global', NULL, 'published', ${f.user.id}, ${f.user.id}) RETURNING id, owner_scope`);
      for (const row of extra.rows)
        await db.insert(schema.opportunityTargetCampus).values({
          opportunityId: row.id,
          campusId: row.owner_scope === "global" ? f.remoteCampus.id : f.campus.id,
        });
      await db.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
      const schedule = await getOverviewSchedule(f.scope, undefined, db);
      expect(schedule.events).toBe(7);
      expect(schedule.upcomingEvents).toHaveLength(5);
      expect(schedule.deadlines).toBe(2);
    }));

  it("runs overview reads for the real authorization actors and denies every student and anonymous scope", () =>
    withRollback(async (db) => {
      const fixtures = await seedAuthzFixtures(db);
      for (const actor of ["caG", "presG", "caJ", "sa"] as const) {
        const scope = await scopeFor(fixtures.fixtures[actor].viewer, "students", "read", { db });
        const id = actor === "caJ" ? fixtures.campuses.J.id : fixtures.campuses.G.id;
        expect((await getCampusOverview(scope, id, db)).campusId).toBe(id);
      }
      for (const actor of ["stuG1", "stuG2", "stuG3", "stuJ1"] as const) {
        const scope = await scopeFor(fixtures.fixtures[actor].viewer, "directory", "read", { db });
        await expect(getCampusOverview(scope, fixtures.campuses.G.id, db)).rejects.toBeInstanceOf(
          ForbiddenError,
        );
      }
      const publicScope = await scopeFor(ANONYMOUS_VIEWER, "public", "read", { db });
      await expect(
        getCampusOverview(publicScope, fixtures.campuses.G.id, db),
      ).rejects.toBeInstanceOf(ForbiddenError);
    }));
});
