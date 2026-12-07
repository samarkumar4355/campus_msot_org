import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { makeBatch, makeSession } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { makeAnalyticsFixture } from "../../test/analytics-fixture";
import { ForbiddenError, scopeFor } from "../authz";
import { getExportList } from "../exports";
import { REPORT_KEYS, REPORT_LIST, type ReportKey } from "../list/reports";
import { getHqComparison } from "./hq-comparison";
import { getReport, type ReportRow } from "./reports";

async function reportFixture(db: Executor) {
  const f = await makeAnalyticsFixture(db);
  const actorId = f.auth.fixtures.sa.viewer.userId;
  if (!actorId) throw new Error("Missing DEMO HQ actor");
  const [work] = await db
    .insert(schema.workItem)
    .values({
      studentId: f.alice.id,
      campusId: f.campus.id,
      title: "DEMO Decided achievement",
      kind: "achievement",
      status: "pending",
      submittedAt: new Date("2026-11-20T06:00:00Z"),
    })
    .returning();
  if (!work) throw new Error("Missing DEMO work");
  await db.insert(schema.workReview).values({
    workItemId: work.id,
    itemVersion: 1,
    reviewerUserId: actorId,
    decision: "verified",
    decidedAt: new Date("2026-11-22T06:00:00Z"),
  });
  await db
    .update(schema.workItem)
    .set({ status: "verified" })
    .where(eq(schema.workItem.id, work.id));
  await db
    .update(schema.studentProfile)
    .set({ profileCompletedAt: new Date("2026-11-20T06:00:00Z") })
    .where(eq(schema.studentProfile.studentId, f.alice.id));
  for (const [person, platform, points, rating, day] of [
    [f.alice, "leetcode", 100, 1000, 1],
    [f.alice, "leetcode", 200, 1100, 20],
    [f.bob, "leetcode", 400, null, 20],
    [f.alice, "codeforces", null, 1200, 20],
    [f.alice, "codechef", 50, 1400, 20],
  ] as const)
    await db.insert(schema.codingMetricsHistory).values({
      studentId: person.id,
      platform,
      problemPoints: points,
      rating,
      solvedTotal: points,
      source: "api",
      asOf: new Date(`2026-11-${String(day).padStart(2, "0")}T06:00:00Z`),
      capturedAt: new Date(`2026-11-${String(day).padStart(2, "0")}T06:00:00Z`),
    });
  const [listing] = await db
    .select()
    .from(schema.opportunity)
    .where(eq(schema.opportunity.ownerCampusId, f.campus.id));
  if (!listing) throw new Error("Missing DEMO opportunity");
  await db
    .insert(schema.opportunityBookmark)
    .values({ studentId: f.alice.id, opportunityId: listing.id });
  return { ...f, listing };
}

const metric = (rows: readonly ReportRow[], name: string, group?: string): ReportRow | undefined =>
  rows.find((row) => row.metric === name && (!group || row.group === group));

describe("nine scoped reports", () => {
  it("follows transferred work ownership and excludes its previous campus", () =>
    withRollback(async (db) => {
      const f = await reportFixture(db);
      const newBatch = await makeBatch(db, f.empty.id);
      await db
        .update(schema.enrolment)
        .set({ isActive: false, endsOn: "2026-12-02" })
        .where(eq(schema.enrolment.studentId, f.alice.id));
      await db
        .update(schema.student)
        .set({ campusId: f.empty.id })
        .where(eq(schema.student.id, f.alice.id));
      await db.insert(schema.enrolment).values({
        studentId: f.alice.id,
        batchId: newBatch.id,
        startsOn: "2026-12-03",
        isActive: true,
        reason: "transfer",
      });
      const [overview] = await getHqComparison(f.hq, { campusId: f.empty.id }, db);
      expect(overview).toMatchObject({
        students: 1,
        verifiedProjects: 1,
        verificationBacklog: 1,
        hackathonPoints: 9,
      });
      const transferredWork = await db
        .select()
        .from(schema.workItem)
        .where(eq(schema.workItem.studentId, f.alice.id));
      expect(transferredWork.length).toBeGreaterThan(0);
      expect(transferredWork.every((row) => row.campusId === f.empty.id)).toBe(true);
      expect((await getHqComparison(f.hq, { campusId: f.campus.id }, db))[0]).toMatchObject({
        verifiedProjects: 0,
        verificationBacklog: 0,
        hackathonPoints: 0,
      });
      const query = { ...REPORT_LIST.defaults(), pageSize: 100, filters: { campusId: f.empty.id } };
      const comparison = await getReport(f.hq, "campus-comparison", query, db);
      expect(comparison.rows.find((row) => row.metric === "Decisions per week")?.value).toBe(1);
      const oldQuery = { ...query, filters: { campusId: f.campus.id } };
      expect(
        (await getReport(f.hq, "campus-comparison", oldQuery, db)).rows.some(
          (row) => row.metric === "Decisions per week",
        ),
      ).toBe(false);
      expect((await getReport(f.hq, "verification", oldQuery, db)).total).toBe(0);
    }));
  it("counts each snapshot row once when academic session date ranges overlap", () =>
    withRollback(async (db) => {
      const f = await reportFixture(db);
      const overlap = await makeSession(db, { startsOn: "2026-07-01", endsOn: "2027-06-30" });
      await db
        .insert(schema.batchSessionYear)
        .values({ batchId: f.batch.id, sessionId: overlap.id, yearOfStudy: 3 });
      const query = {
        ...REPORT_LIST.defaults(),
        pageSize: 100,
        filters: { campusId: f.campus.id },
      };
      const result = await getReport(f.hq, "readiness", query, db);
      expect(
        result.rows
          .filter((row) => row.metric === "Snapshot students")
          .reduce((sum, row) => sum + (row.value ?? 0), 0),
      ).toBe(1);
      const selected = await getReport(
        f.hq,
        "readiness",
        { ...query, filters: { ...query.filters, sessionId: f.session.id, year: 2 } },
        db,
      );
      expect(selected.rows.find((row) => row.metric === "Snapshot students")?.value).toBe(1);
      expect(selected.rows.every((row) => row.group.endsWith("Year 2"))).toBe(true);
    }));
  it("checks all nine reports against independent fixture expectations", () =>
    withRollback(async (db) => {
      const f = await reportFixture(db);
      const read = async (key: ReportKey) =>
        (
          await getReport(
            f.hq,
            key,
            { ...REPORT_LIST.defaults(), pageSize: 100, filters: { campusId: f.campus.id } },
            db,
          )
        ).rows;
      const comparison = await read("campus-comparison");
      expect(metric(comparison, "Students")?.value).toBe(3);
      expect(metric(comparison, "Readiness average")?.value).toBe(60);
      expect(metric(comparison, "Platform participation")?.value).toBe(66.7);
      expect(metric(comparison, "Decisions per week")?.value).toBe(1);
      expect(metric(comparison, "Median time to decide")?.value).toBe(48);
      const readiness = await read("readiness");
      expect(metric(readiness, "Readiness average")?.value).toBe(60);
      expect(metric(readiness, "Snapshot average")?.value).toBe(75);
      expect(
        readiness
          .filter((row) => row.metric === "Snapshot students")
          .reduce((sum, row) => sum + (row.value ?? 0), 0),
      ).toBe(1);
      const adoption = await read("profile-adoption");
      expect(metric(adoption, "Profile completion %")?.value).toBe(33.3);
      expect(metric(adoption, "Platform linked %", "leetcode")?.value).toBe(66.7);
      expect(metric(adoption, "First profile completion")?.value).toBe(1);
      const coding = await read("coding");
      expect(metric(coding, "Participants observed", "leetcode")?.value).toBe(2);
      expect(metric(coding, "Average problem points", "leetcode")?.value).toBe(300);
      expect(metric(coding, "Average rating", "leetcode")?.value).toBe(1100);
      expect(metric(coding, "Average rating", "codechef")?.value).toBe(1400);
      const oss = await read("open-source");
      for (const [name, value] of [
        ["Opened", 3],
        ["Merged", 1],
        ["Closed unmerged", 1],
        ["Organisations", 1],
        ["Contributing students", 1],
      ] as const)
        expect(metric(oss, name)?.value, name).toBe(value);
      const verification = await read("verification");
      expect(metric(verification, "Status: pending")?.value).toBe(1);
      expect(metric(verification, "Approval rate")?.value).toBe(100);
      expect(
        verification
          .filter((row) => row.metric.startsWith("Pending age:"))
          .reduce((sum, row) => sum + (row.value ?? 0), 0),
      ).toBe(1);
      const opportunities = await read("opportunities");
      for (const name of [
        "Listings",
        "Listings matching at least one active student",
        "Bookmarks",
        "Source mix",
      ])
        expect(metric(opportunities, name)?.value, name).toBe(1);
      const sgpa = (await read("sgpa")).filter((row) => row.campusId === f.campus.id);
      expect(metric(sgpa, "Students with SGPA", "Semester 1")?.value).toBe(2);
      expect(metric(sgpa, "Average SGPA", "Semester 1")?.value).toBe(7);
      const followup = await read("action-required");
      expect(JSON.stringify(followup)).not.toMatch(
        /active_backlogs|low_attendance|missing_assessment/u,
      );
      expect(followup.every((row) => row.nextStep && row.reasons)).toBe(true);
    }));

  it("exports every full filtered report using the same query; checks sorting, pagination, dates and absence of personal data from aggregates", () =>
    withRollback(async (db) => {
      const f = await reportFixture(db);
      for (const key of REPORT_KEYS) {
        const query = {
          ...REPORT_LIST.defaults(),
          pageSize: 2,
          filters: { campusId: f.campus.id },
        };
        const page = await getReport(f.hq, key, query, db);
        const all = await getReport(f.hq, key, query, db, true);
        expect(all.rows).toHaveLength(page.total);
        expect(page.rows).toEqual(all.rows.slice(0, 2));
        expect(all.rows.every((row) => row.campusId === f.campus.id)).toBe(true);
        const exported = getExportList(`reports.${key}`);
        if (!exported) throw new Error(`Missing reports.${key}`);
        const prepared = await exported.runCsvExport(
          f.hq,
          exported.parseParams(new URLSearchParams({ campusId: f.campus.id, pageSize: "2" })),
          db,
        );
        expect(prepared.rowCount, key).toBe(all.total);
        const csv = await new Response(prepared.stream).text();
        expect(csv).toContain("campus");
        if (key !== "action-required") {
          for (const secret of [
            f.alice.id,
            f.alice.fullName,
            f.alice.officialEmail,
            f.alice.rollNo,
          ]) {
            expect(csv).not.toContain(secret);
            expect(JSON.stringify(all)).not.toContain(secret);
          }
        }
      }
      const old = await getReport(
        f.hq,
        "coding",
        { ...REPORT_LIST.defaults(), filters: { campusId: f.campus.id, to: "2026-10-31" } },
        db,
      );
      expect(
        old.rows.every((row) => row.metric === "Linked participants" && row.period === "Current"),
      ).toBe(true);
      const filtered = await getReport(
        f.hq,
        "coding",
        {
          ...REPORT_LIST.defaults(),
          filters: {
            campusId: f.campus.id,
            platform: "codeforces",
            batchId: f.batch.id,
            sectionId: f.section.id,
            year: 2,
            sessionId: f.session.id,
            from: "2026-11-20",
            to: "2026-11-20",
          },
        },
        db,
      );
      expect(filtered.rows.every((row) => row.group === "codeforces")).toBe(true);
      expect(metric(filtered.rows, "Average rating")?.value).toBe(1200);
    }));

  it("enforces real campus grants, export scope, President privacy and member denials on all nine reports", () =>
    withRollback(async (db) => {
      const f = await reportFixture(db);
      const staff = await scopeFor(f.auth.fixtures.caG.viewer, "reports", "read", { db });
      const president = await scopeFor(f.auth.fixtures.presG.viewer, "reports", "read", { db });
      for (const key of REPORT_KEYS) {
        const local = await getReport(staff, key, { ...REPORT_LIST.defaults(), pageSize: 100 }, db);
        expect(local.rows.every((row) => row.campusId === f.auth.campuses.G.id)).toBe(true);
        await expect(
          getReport(
            staff,
            key,
            { ...REPORT_LIST.defaults(), filters: { campusId: f.campus.id } },
            db,
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        const member = await scopeFor(f.auth.fixtures.stuG1.viewer, "directory", "read", { db });
        await expect(getReport(member, key, REPORT_LIST.defaults(), db)).rejects.toBeInstanceOf(
          ForbiddenError,
        );
        const empty = await getReport(
          f.hq,
          key,
          { ...REPORT_LIST.defaults(), filters: { campusId: f.empty.id } },
          db,
        );
        expect(empty.rows).toEqual([]);
      }
      const action = await getReport(
        president,
        "action-required",
        { ...REPORT_LIST.defaults(), pageSize: 100 },
        db,
      );
      const staffAction = await getReport(
        staff,
        "action-required",
        { ...REPORT_LIST.defaults(), pageSize: 100 },
        db,
      );
      for (const payload of [JSON.stringify(action), JSON.stringify(staffAction)])
        for (const field of ["active_backlogs", "low_attendance", "cgpa", "attendancePct"])
          expect(payload).not.toContain(field);
    }));
});
