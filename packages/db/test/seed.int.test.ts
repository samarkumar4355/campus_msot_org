/**
 * seed:dev idempotency and content (P2-AC-4), withTransaction, and campus-scoped helpers (2.4).
 * Runs inside rolled-back transactions on the _test database.
 */
import { eq, inArray, like, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { demoCounts, seedDev } from "../seed/dev";
import {
  academicSession,
  allowedEmailDomain,
  campus,
  club,
  enrolment,
  externalAccount,
  student,
} from "../src/schema";
import {
  countCampusStudents,
  getCampusStudent,
  listCampusBatches,
  listCampusSections,
  listCampusStudents,
} from "../src/scoped";
import { withTransaction } from "../src/tx";
import { makeCampus, makeSession } from "./fixtures";
import { type Executor, withRollback } from "./harness";

const EXPECTED = {
  campus: 3,
  academic_session: 1,
  program: 1,
  batch: 5,
  batch_session_year: 5,
  section: 10,
  student: 300,
  student_profile: 300,
  enrolment: 300,
  external_account: 60 + 10, // every 10th: github + codeforces; every 30th: + leetcode
  allowed_email_domain: 2,
  club: 12,
};

async function campusIdsBySlug(db: Executor) {
  const rows = await db
    .select({ id: campus.id, slug: campus.slug })
    .from(campus)
    .where(inArray(campus.slug, ["ghaziabad", "bangalore", "jaipur"]));
  return Object.fromEntries(rows.map((r) => [r.slug, r.id])) as Record<string, string>;
}

describe("seed:dev", () => {
  it("supports the 10000-student performance dataset without oversized parameter batches", () =>
    withRollback(async (db) => {
      const first = await seedDev(db, { studentCount: 10000 });
      expect(first.student).toBe(10000);
      expect(first.student_profile).toBe(10000);
      expect(first.enrolment).toBe(10000);
      expect(first.external_account).toBe(2333);
      expect(await seedDev(db, { studentCount: 10000 })).toEqual(first);
      const perBatch = await db.execute<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM enrolment e JOIN student s ON s.id = e.student_id
         WHERE e.is_active AND s.official_email::text LIKE 'demo.student%@students.mirai.test'
         GROUP BY e.batch_id`);
      expect(perBatch.rows.map((row) => row.n)).toEqual([2000, 2000, 2000, 2000, 2000]);
    }));

  it("rejects invalid performance dataset sizes before writing", () =>
    withRollback(async (db) => {
      for (const studentCount of [0, 9, 50005, Number.NaN])
        await expect(seedDev(db, { studentCount })).rejects.toThrow(RangeError);
    }));

  it("is idempotent: a second run gives identical counts (and the expected totals)", () =>
    withRollback(async (db) => {
      const first = await seedDev(db);
      const second = await seedDev(db);
      expect(second).toEqual(first);
      expect(first).toEqual(EXPECTED);
      const ids = Object.values(await campusIdsBySlug(db));
      expect(await demoCounts(db, ids)).toEqual(EXPECTED);
    }));

  it("creates only DEMO students with .test emails, 60 per batch, one active enrolment each", () =>
    withRollback(async (db) => {
      await seedDev(db);
      const ids = Object.values(await campusIdsBySlug(db));
      const rows = await db.select().from(student).where(inArray(student.campusId, ids));
      expect(rows).toHaveLength(300);
      for (const s of rows) {
        expect(s.fullName).toMatch(/^DEMO Student \d{3}$/);
        expect(s.officialEmail).toMatch(/^demo\.student\d{3}@students\.mirai\.test$/);
        expect(s.rollNo).toMatch(/^DEMO-\d{3}$/);
      }
      expect(rows.map((r) => r.officialEmail)).toContain("demo.student001@students.mirai.test");

      const perBatch = await db.execute<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM enrolment e JOIN student s ON s.id = e.student_id
         WHERE e.is_active AND s.campus_id IN ${ids} GROUP BY e.batch_id`);
      expect(perBatch.rows.map((r) => r.n)).toEqual([60, 60, 60, 60, 60]);

      const accounts = await db
        .select({ verified: externalAccount.ownershipVerifiedAt, handle: externalAccount.handle })
        .from(externalAccount)
        .innerJoin(student, eq(student.id, externalAccount.studentId))
        .where(inArray(student.campusId, ids));
      expect(accounts.every((a) => a.verified === null && a.handle.startsWith("msot-demo-"))).toBe(
        true,
      );
    }));

  it("sets up the campuses, the current session, year-of-study mapping and DEMO domains", () =>
    withRollback(async (db) => {
      await seedDev(db);
      const campuses = await db
        .select({ slug: campus.slug, name: campus.name })
        .from(campus)
        .where(inArray(campus.slug, ["ghaziabad", "bangalore", "jaipur"]))
        .orderBy(campus.slug);
      expect(campuses).toEqual([
        { slug: "bangalore", name: "Rathinam · Bangalore (confirm)" },
        { slug: "ghaziabad", name: "Ghaziabad" },
        { slug: "jaipur", name: "Jaipur" },
      ]);
      const clubs = await db
        .select({ name: club.name, slug: club.slug })
        .from(club)
        .where(
          eq(club.campusId, campuses.length > 0 ? (await campusIdsBySlug(db)).ghaziabad! : ""),
        );
      expect(clubs.map((item) => item.name).sort()).toEqual([
        "Kaizen Tech (DEMO)",
        "Khel Society (DEMO)",
        "Malhar (DEMO)",
        "Nexcell (DEMO)",
      ]);

      const current = await db
        .select()
        .from(academicSession)
        .where(eq(academicSession.isCurrent, true));
      expect(current.map((s) => s.label)).toEqual(["2026-27"]);

      const years = await db.execute<{ slug: string; label: string; year: number }>(sql`
        SELECT c.slug, b.label, y.year_of_study AS year
          FROM batch_session_year y JOIN batch b ON b.id = y.batch_id JOIN campus c ON c.id = b.campus_id
         WHERE c.slug IN ('ghaziabad', 'bangalore', 'jaipur') ORDER BY c.slug, b.start_year`);
      expect(years.rows).toEqual([
        { slug: "bangalore", label: "2025–2029", year: 2 },
        { slug: "bangalore", label: "2026–2030", year: 1 },
        { slug: "ghaziabad", label: "2025–2029", year: 2 },
        { slug: "ghaziabad", label: "2026–2030", year: 1 },
        { slug: "jaipur", label: "2026–2030", year: 1 },
      ]);

      const domains = await db
        .select({ domain: allowedEmailDomain.domain, kind: allowedEmailDomain.kind })
        .from(allowedEmailDomain)
        .where(like(allowedEmailDomain.domain, "%.test"))
        .orderBy(allowedEmailDomain.kind);
      expect(domains).toEqual([
        { domain: "students.mirai.test", kind: "student" },
        { domain: "staff.mirai.test", kind: "staff" },
      ]);
    }));

  it("moves the 'current' flag off any other session instead of failing", () =>
    withRollback(async (db) => {
      await db.execute(sql`UPDATE academic_session SET is_current = false WHERE is_current`);
      await makeSession(db, { label: "2025-26", isCurrent: true });
      await seedDev(db);
      const current = await db
        .select()
        .from(academicSession)
        .where(eq(academicSession.isCurrent, true));
      expect(current.map((s) => s.label)).toEqual(["2026-27"]);
    }));
});

describe("withTransaction", () => {
  it("commits on success and rolls back (only its own work) on error", () =>
    withRollback(async (db) => {
      const kept = await withTransaction(db, (tx) => makeCampus(tx));
      await expect(
        withTransaction(db, async (tx) => {
          await makeCampus(tx, { slug: "rolled-back-campus" });
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");
      const slugs = (await db.select({ slug: campus.slug }).from(campus)).map((c) => c.slug);
      expect(slugs).toContain(kept.slug);
      expect(slugs).not.toContain("rolled-back-campus");
    }));
});

describe("campus-scoped helpers return only rows of the given campuses", () => {
  it("filters students, batches and sections by campusIds; 'all' is explicit", () =>
    withRollback(async (db) => {
      await seedDev(db);
      const { ghaziabad, jaipur } = await campusIdsBySlug(db);

      const gzb = await listCampusStudents(db, { campusIds: [ghaziabad!], limit: 500 });
      expect(gzb).toHaveLength(120);
      expect(gzb.every((s) => s.campusId === ghaziabad)).toBe(true);

      expect(await countCampusStudents(db, { campusIds: [jaipur!] })).toBe(60);
      expect(await countCampusStudents(db, { campusIds: [ghaziabad!, jaipur!] })).toBe(180);
      expect(await countCampusStudents(db, { campusIds: "all" })).toBeGreaterThanOrEqual(300);
      expect(await countCampusStudents(db, { campusIds: [jaipur!], status: ["active"] })).toBe(0);

      const jaipurStudent = (await listCampusStudents(db, { campusIds: [jaipur!], limit: 1 }))[0]!;
      await expect(
        getCampusStudent(db, { campusIds: [jaipur!], id: jaipurStudent.id }),
      ).resolves.toMatchObject({ id: jaipurStudent.id });
      // Same id, wrong campus: not found (no cross-campus read).
      await expect(
        getCampusStudent(db, { campusIds: [ghaziabad!], id: jaipurStudent.id }),
      ).resolves.toBeUndefined();

      expect((await listCampusBatches(db, { campusIds: [ghaziabad!] })).length).toBe(2);
      const sections = await listCampusSections(db, { campusIds: [jaipur!] });
      expect(sections.map((s) => s.code)).toEqual(["A", "B"]);
      expect(sections.every((s) => s.campusId === jaipur)).toBe(true);

      const page2 = await listCampusStudents(db, { campusIds: [jaipur!], limit: 50, offset: 50 });
      expect(page2).toHaveLength(10);
      expect(page2.every((s) => s.campusId === jaipur)).toBe(true);
      // Enrolment rows exist for every scoped student.
      const enrolled = await db
        .select({ id: enrolment.id })
        .from(enrolment)
        .where(
          inArray(
            enrolment.studentId,
            gzb.map((s) => s.id),
          ),
        );
      expect(enrolled).toHaveLength(120);
    }));
});
