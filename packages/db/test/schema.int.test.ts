/**
 * Core schema v1 constraints and triggers (Prompt 2.3; P2-AC-2, P2-AC-3). Every test runs in a
 * rolled-back transaction as `campus_app`, the runtime role.
 */
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  allowedEmailDomain,
  auditLog,
  batch,
  batchSessionYear,
  campus,
  club,
  clubMembership,
  enrolment,
  event,
  externalAccount,
  fieldVisibilityOverride,
  importJob,
  importJobRow,
  landingCard,
  rateLimitBucket,
  section,
  student,
  studentProfile,
  systemSetting,
} from "../src/schema";
import {
  makeBatch,
  makeCampus,
  makeExternalAccount,
  makeProgram,
  makeSection,
  makeSession,
  makeStudent,
  makeUser,
} from "./fixtures";
import { expectPgError, testDb, testOwnerPool, withRollback, type Executor } from "./harness";

const UNIQUE = "23505";
const CHECK = "23514";
const NOT_NULL = "23502";
const BAD_ENUM = "22P02";
const DENIED = "42501";

describe("P18 opportunity search schema", () => {
  it("has generated FTS and GIN/trigram indexes without ingestion tables", async () => {
    const result = await testDb().execute<{ indexname: string; indexdef: string }>(sql`
      SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'opportunity'
    `);
    const names = new Set(result.rows.map((row) => row.indexname));
    for (const name of [
      "opportunity_status_deadline_idx",
      "opportunity_skills_gin_idx",
      "opportunity_title_trgm_idx",
      "opportunity_organiser_trgm_idx",
      "opportunity_search_vector_idx",
      "opportunity_source_external_key",
    ])
      expect(names.has(name)).toBe(true);
    const [column] = (
      await testDb().execute<{ attgenerated: string }>(sql`
      SELECT attgenerated FROM pg_attribute
      WHERE attrelid = 'opportunity'::regclass AND attname = 'search_vector'
    `)
    ).rows;
    expect(column?.attgenerated).toBe("s");
    const [deferred] = (
      await testDb().execute<{ source: string | null; candidate: string | null }>(sql`
      SELECT to_regclass('opportunity_source')::text AS source,
             to_regclass('opportunity_candidate')::text AS candidate
    `)
    ).rows;
    expect(deferred).toEqual({ source: null, candidate: null });
  });
});

/** Campus with two batches, a section in each, and a student enrolled in batch A. */
async function campusWithStudent(db: Executor) {
  const c = await makeCampus(db);
  const batchA = await makeBatch(db, c.id, { startYear: 2026 });
  const batchB = await makeBatch(db, c.id, { startYear: 2025 });
  const sectionA = await makeSection(db, batchA.id, "A");
  const sectionB = await makeSection(db, batchB.id, "A");
  const s = await makeStudent(db, c.id);
  return { campus: c, batchA, batchB, sectionA, sectionB, student: s };
}

const enrol = (
  db: Executor,
  values: { studentId: string; batchId: string; sectionId?: string | null; isActive?: boolean },
) =>
  db
    .insert(enrolment)
    .values({ reason: "admission", startsOn: "2026-08-01", ...values })
    .returning();

// ---------------------------------------------------------------------------------------------
describe("P2-AC-3 student: UNIQUE(campus_id, roll_no) and UNIQUE(official_email)", () => {
  it("rejects a duplicate roll number on the same campus, case-insensitively (citext)", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      await makeStudent(db, c.id, { rollNo: "MSOT-001" });
      await expectPgError(db, (sp) => makeStudent(sp, c.id, { rollNo: "msot-001" }), {
        code: UNIQUE,
        constraint: "student_campus_roll_no_key",
      });
    }));

  it("allows the same roll number on another campus (import rejects it; OQ-03)", () =>
    withRollback(async (db) => {
      const a = await makeCampus(db);
      const b = await makeCampus(db);
      await makeStudent(db, a.id, { rollNo: "MSOT-001" });
      await expect(makeStudent(db, b.id, { rollNo: "MSOT-001" })).resolves.toBeDefined();
    }));

  it("rejects a duplicate official email, case-insensitively, across campuses", () =>
    withRollback(async (db) => {
      const a = await makeCampus(db);
      const b = await makeCampus(db);
      await makeStudent(db, a.id, { officialEmail: "dup@students.example.test" });
      await expectPgError(
        db,
        (sp) => makeStudent(sp, b.id, { officialEmail: "DUP@Students.Example.test" }),
        { code: UNIQUE, constraint: "student_official_email_key" },
      );
    }));

  it("rejects an invalid status value and a malformed email", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      await expectPgError(db, (sp) => makeStudent(sp, c.id, { status: "deleted" as never }), {
        code: BAD_ENUM,
      });
      await expectPgError(db, (sp) => makeStudent(sp, c.id, { officialEmail: "not-an-email" }), {
        code: CHECK,
        constraint: "student_official_email_format_check",
      });
    }));
});

// ---------------------------------------------------------------------------------------------
describe("P2-AC-3 enrolment: one active enrolment per student", () => {
  it("rejects a second active enrolment", () =>
    withRollback(async (db) => {
      const f = await campusWithStudent(db);
      await enrol(db, { studentId: f.student.id, batchId: f.batchA.id, sectionId: f.sectionA.id });
      await expectPgError(
        db,
        (sp) => enrol(sp, { studentId: f.student.id, batchId: f.batchB.id }),
        { code: UNIQUE, constraint: "enrolment_one_active_per_student_idx" },
      );
    }));

  it("allows history: any number of inactive rows plus one active row", () =>
    withRollback(async (db) => {
      const f = await campusWithStudent(db);
      await enrol(db, { studentId: f.student.id, batchId: f.batchB.id, isActive: false });
      await enrol(db, { studentId: f.student.id, batchId: f.batchB.id, isActive: false });
      await expect(
        enrol(db, { studentId: f.student.id, batchId: f.batchA.id }),
      ).resolves.toHaveLength(1);
    }));

  it("rejects ends_on before starts_on", () =>
    withRollback(async (db) => {
      const f = await campusWithStudent(db);
      await expectPgError(
        db,
        (sp) =>
          sp.insert(enrolment).values({
            studentId: f.student.id,
            batchId: f.batchA.id,
            reason: "admission",
            startsOn: "2026-08-01",
            endsOn: "2026-07-01",
            isActive: false,
          }),
        { code: CHECK, constraint: "enrolment_dates_check" },
      );
    }));
});

describe("P2-AC-3 enrolment trigger: batch and section belong to the student's campus", () => {
  it("rejects an active enrolment in another campus's batch", () =>
    withRollback(async (db) => {
      const f = await campusWithStudent(db);
      const other = await makeCampus(db);
      const otherBatch = await makeBatch(db, other.id);
      await expectPgError(
        db,
        (sp) => enrol(sp, { studentId: f.student.id, batchId: otherBatch.id }),
        { code: CHECK, constraint: "enrolment_batch_campus_check" },
      );
    }));

  it("rejects a section that belongs to a different batch (even the same campus)", () =>
    withRollback(async (db) => {
      const f = await campusWithStudent(db);
      await expectPgError(
        db,
        (sp) =>
          enrol(sp, { studentId: f.student.id, batchId: f.batchA.id, sectionId: f.sectionB.id }),
        { code: CHECK, constraint: "enrolment_section_batch_check" },
      );
    }));

  it("rejects a section of another campus", () =>
    withRollback(async (db) => {
      const f = await campusWithStudent(db);
      const other = await makeCampus(db);
      const otherSection = await makeSection(db, (await makeBatch(db, other.id)).id);
      await expectPgError(
        db,
        (sp) =>
          enrol(sp, { studentId: f.student.id, batchId: f.batchA.id, sectionId: otherSection.id }),
        { code: CHECK, constraint: "enrolment_section_batch_check" },
      );
    }));

  it("rejects moving an active enrolment to another campus's batch (UPDATE)", () =>
    withRollback(async (db) => {
      const f = await campusWithStudent(db);
      const [row] = await enrol(db, { studentId: f.student.id, batchId: f.batchA.id });
      const otherBatch = await makeBatch(db, (await makeCampus(db)).id);
      await expectPgError(
        db,
        (sp) =>
          sp.update(enrolment).set({ batchId: otherBatch.id }).where(eq(enrolment.id, row!.id)),
        { code: CHECK, constraint: "enrolment_batch_campus_check" },
      );
    }));

  it("keeps cross-campus history after a transfer, but refuses to re-activate it", () =>
    withRollback(async (db) => {
      const f = await campusWithStudent(db);
      const [old] = await enrol(db, { studentId: f.student.id, batchId: f.batchA.id });
      const target = await makeCampus(db);
      const targetBatch = await makeBatch(db, target.id);

      // Transfer: end the old enrolment, move the student, enrol in the new campus.
      await db.update(enrolment).set({ isActive: false }).where(eq(enrolment.id, old!.id));
      await db.update(student).set({ campusId: target.id }).where(eq(student.id, f.student.id));
      await enrol(db, { studentId: f.student.id, batchId: targetBatch.id, isActive: true });

      // The old row now points at the previous campus: allowed as inactive history...
      await db
        .update(enrolment)
        .set({ isActive: false })
        .where(eq(enrolment.studentId, f.student.id));
      // ...but it cannot become active again.
      await expectPgError(
        db,
        (sp) => sp.update(enrolment).set({ isActive: true }).where(eq(enrolment.id, old!.id)),
        { code: CHECK, constraint: "enrolment_batch_campus_check" },
      );
    }));

  it("rejects changing a student's campus while an active enrolment points at the old one", () =>
    withRollback(async (db) => {
      const f = await campusWithStudent(db);
      await enrol(db, { studentId: f.student.id, batchId: f.batchA.id });
      const other = await makeCampus(db);
      await expectPgError(
        db,
        (sp) => sp.update(student).set({ campusId: other.id }).where(eq(student.id, f.student.id)),
        { code: CHECK, constraint: "enrolment_batch_campus_check" },
      );
    }));

  it("rejects moving a batch with active enrolments to another campus", () =>
    withRollback(async (db) => {
      const f = await campusWithStudent(db);
      await enrol(db, { studentId: f.student.id, batchId: f.batchA.id });
      const other = await makeCampus(db);
      await expectPgError(
        db,
        (sp) => sp.update(batch).set({ campusId: other.id }).where(eq(batch.id, f.batchA.id)),
        { code: CHECK, constraint: "enrolment_batch_campus_check" },
      );
    }));

  it("rejects moving a section that enrolments use to another batch", () =>
    withRollback(async (db) => {
      const f = await campusWithStudent(db);
      // A code that batch B does not have, so only the trigger (not section_batch_code_key) fires.
      const sectionZ = await makeSection(db, f.batchA.id, "Z");
      await enrol(db, { studentId: f.student.id, batchId: f.batchA.id, sectionId: sectionZ.id });
      await expectPgError(
        db,
        (sp) => sp.update(section).set({ batchId: f.batchB.id }).where(eq(section.id, sectionZ.id)),
        { code: CHECK, constraint: "enrolment_section_batch_check" },
      );
    }));
});

// ---------------------------------------------------------------------------------------------
describe("P2-AC-3 external_account partial uniques (WHERE active)", () => {
  it("rejects the same active handle on a platform for two students, case-insensitively", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const a = await makeStudent(db, c.id);
      const b = await makeStudent(db, c.id);
      await makeExternalAccount(db, a.id, { handle: "Tourist", handleNormalized: "Tourist" });
      await expectPgError(
        db,
        (sp) => makeExternalAccount(sp, b.id, { handle: "tourist", handleNormalized: "tourist" }),
        { code: UNIQUE, constraint: "external_account_platform_handle_active_idx" },
      );
    }));

  it("allows the same handle on another platform, and reuse once the old link is inactive", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const a = await makeStudent(db, c.id);
      const b = await makeStudent(db, c.id);
      const first = await makeExternalAccount(db, a.id, { handle: "shared" });
      await makeExternalAccount(db, b.id, {
        handle: "shared",
        platform: "github",
        profileUrl: "https://github.com/shared",
      });
      await db
        .update(externalAccount)
        .set({ active: false })
        .where(eq(externalAccount.id, first.id));
      await expect(makeExternalAccount(db, b.id, { handle: "shared" })).resolves.toBeDefined();
    }));

  it("rejects a second active account for the same student and platform", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const s = await makeStudent(db, c.id);
      await makeExternalAccount(db, s.id, { handle: "first" });
      await expectPgError(db, (sp) => makeExternalAccount(sp, s.id, { handle: "second" }), {
        code: UNIQUE,
        constraint: "external_account_student_platform_active_idx",
      });
    }));

  it("keeps any number of inactive accounts per student and platform (handle history)", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const s = await makeStudent(db, c.id);
      await makeExternalAccount(db, s.id, { handle: "old1", active: false });
      await makeExternalAccount(db, s.id, { handle: "old2", active: false });
      await expect(makeExternalAccount(db, s.id, { handle: "current" })).resolves.toBeDefined();
    }));

  it("rejects an unknown platform and a non-https profile URL", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const s = await makeStudent(db, c.id);
      await expectPgError(
        db,
        (sp) => makeExternalAccount(sp, s.id, { platform: "myspace" as never }),
        { code: BAD_ENUM },
      );
      await expectPgError(
        db,
        (sp) => makeExternalAccount(sp, s.id, { profileUrl: "http://codeforces.com/profile/x" }),
        { code: CHECK, constraint: "external_account_profile_url_check" },
      );
    }));
});

// ---------------------------------------------------------------------------------------------
describe("P2-AC-3 audit_log is append-only for the runtime role", () => {
  const entry = { action: "test.event", entityType: "test", entityId: "1", actorRoles: ["test"] };

  it("allows INSERT and SELECT", () =>
    withRollback(async (db) => {
      const [row] = await db.insert(auditLog).values(entry).returning();
      const found = await db.select().from(auditLog).where(eq(auditLog.id, row!.id));
      expect(found).toHaveLength(1);
      expect(found[0]?.at).toBeInstanceOf(Date);
    }));

  it("denies UPDATE", () =>
    withRollback(async (db) => {
      const [row] = await db.insert(auditLog).values(entry).returning();
      await expectPgError(
        db,
        (sp) => sp.update(auditLog).set({ action: "tampered" }).where(eq(auditLog.id, row!.id)),
        { code: DENIED },
      );
      expect(await db.select().from(auditLog).where(eq(auditLog.id, row!.id))).toEqual([row]);
    }));

  it("denies DELETE and TRUNCATE", () =>
    withRollback(async (db) => {
      const [row] = await db.insert(auditLog).values(entry).returning();
      await expectPgError(db, (sp) => sp.delete(auditLog).where(eq(auditLog.id, row!.id)), {
        code: DENIED,
      });
      await expectPgError(db, (sp) => sp.execute(sql`TRUNCATE audit_log`), { code: DENIED });
      expect(await db.select().from(auditLog).where(eq(auditLog.id, row!.id))).toEqual([row]);
    }));

  it("privileges match: INSERT+SELECT yes, UPDATE/DELETE/TRUNCATE no", async () => {
    const role = await testDb().execute<{
      current_user: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
    }>(sql`
      SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user
    `);
    expect(role.rows[0]).toEqual({
      current_user: "campus_app",
      rolsuper: false,
      rolbypassrls: false,
    });
    const r = await testDb().execute<Record<string, boolean>>(sql`
      SELECT has_table_privilege('campus_app', 'audit_log', 'INSERT')   AS ins,
             has_table_privilege('campus_app', 'audit_log', 'SELECT')   AS sel,
             has_table_privilege('campus_app', 'audit_log', 'UPDATE')   AS upd,
             has_table_privilege('campus_app', 'audit_log', 'DELETE')   AS del,
             has_table_privilege('campus_app', 'audit_log', 'TRUNCATE') AS trn`);
    expect(r.rows[0]).toEqual({ ins: true, sel: true, upd: false, del: false, trn: false });
  });
});

// ---------------------------------------------------------------------------------------------
describe("P2-AC-2 tenancy constraints", () => {
  it("campus slug: citext UNIQUE, format ^[a-z0-9-]{2,40}$, upper case rejected", () =>
    withRollback(async (db) => {
      await makeCampus(db, { slug: "ghaziabad-t" });
      await expectPgError(db, (sp) => makeCampus(sp, { slug: "GHAZIABAD-T" }), {
        code: CHECK,
        constraint: "campus_slug_format_check",
      });
      await expectPgError(db, (sp) => makeCampus(sp, { slug: "ghaziabad-t" }), {
        code: UNIQUE,
        constraint: "campus_slug_key",
      });
      for (const slug of ["x", "has space", "under_score", "a".repeat(41)]) {
        await expectPgError(db, (sp) => makeCampus(sp, { slug }), {
          code: CHECK,
          constraint: "campus_slug_format_check",
        });
      }
    }));

  it("campus: description column exists; status enum rejects unknown values", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db, { description: "TEST public blurb" });
      expect(c.description).toBe("TEST public blurb");
      expect(c.status).toBe("active");
      await expectPgError(db, (sp) => makeCampus(sp, { status: "closed" as never }), {
        code: BAD_ENUM,
      });
    }));

  it("academic_session: only one current session; label unique; ends after start", () =>
    withRollback(async (db) => {
      // The dev seed may already have a current session in a non-test DB; clear it in this tx.
      await db.execute(sql`UPDATE academic_session SET is_current = false WHERE is_current`);
      await makeSession(db, { isCurrent: true });
      await makeSession(db, { isCurrent: false });
      await expectPgError(db, (sp) => makeSession(sp, { isCurrent: true }), {
        code: UNIQUE,
        constraint: "academic_session_one_current_idx",
      });
      const s = await makeSession(db);
      await expectPgError(db, (sp) => makeSession(sp, { label: s.label }), {
        code: UNIQUE,
        constraint: "academic_session_label_key",
      });
      await expectPgError(
        db,
        (sp) => makeSession(sp, { startsOn: "2027-01-01", endsOn: "2026-01-01" }),
        { code: CHECK, constraint: "academic_session_dates_check" },
      );
    }));

  it("batch: UNIQUE(campus_id, program_id, start_year), NULL program included", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const p = await makeProgram(db);
      await makeBatch(db, c.id, { programId: p.id, startYear: 2026 });
      await expectPgError(db, (sp) => makeBatch(sp, c.id, { programId: p.id, startYear: 2026 }), {
        code: UNIQUE,
        constraint: "batch_campus_program_start_year_key",
      });
      await makeBatch(db, c.id, { programId: null, startYear: 2026 });
      await expectPgError(db, (sp) => makeBatch(sp, c.id, { programId: null, startYear: 2026 }), {
        code: UNIQUE,
        constraint: "batch_campus_program_start_year_key",
      });
      await expectPgError(
        db,
        (sp) => makeBatch(sp, c.id, { startYear: 2027, endYear: 2027, programId: p.id }),
        { code: CHECK, constraint: "batch_years_check" },
      );
    }));

  it("section: UNIQUE(batch_id, code)", () =>
    withRollback(async (db) => {
      const b = await makeBatch(db, (await makeCampus(db)).id);
      await makeSection(db, b.id, "A");
      await expectPgError(db, (sp) => makeSection(sp, b.id, "A"), {
        code: UNIQUE,
        constraint: "section_batch_code_key",
      });
    }));

  it("batch_session_year: PK(batch_id, session_id); year_of_study between 1 and 6", () =>
    withRollback(async (db) => {
      const b = await makeBatch(db, (await makeCampus(db)).id);
      const s = await makeSession(db);
      await db.insert(batchSessionYear).values({ batchId: b.id, sessionId: s.id, yearOfStudy: 1 });
      await expectPgError(
        db,
        (sp) =>
          sp.insert(batchSessionYear).values({ batchId: b.id, sessionId: s.id, yearOfStudy: 2 }),
        { code: UNIQUE, constraint: "batch_session_year_pkey" },
      );
      for (const yearOfStudy of [0, 7]) {
        const s2 = await makeSession(db);
        await expectPgError(
          db,
          (sp) =>
            sp.insert(batchSessionYear).values({ batchId: b.id, sessionId: s2.id, yearOfStudy }),
          { code: CHECK, constraint: "batch_session_year_year_check" },
        );
      }
    }));

  it("allowed_email_domain: UNIQUE(domain, kind) case-insensitive; format checked", () =>
    withRollback(async (db) => {
      await db.insert(allowedEmailDomain).values({ domain: "uni.example.test", kind: "student" });
      await db.insert(allowedEmailDomain).values({ domain: "uni.example.test", kind: "staff" });
      await expectPgError(
        db,
        (sp) =>
          sp.insert(allowedEmailDomain).values({ domain: "UNI.example.test", kind: "student" }),
        { code: CHECK, constraint: "allowed_email_domain_format_check" },
      );
      await expectPgError(
        db,
        (sp) =>
          sp.insert(allowedEmailDomain).values({ domain: "uni.example.test", kind: "student" }),
        { code: UNIQUE, constraint: "allowed_email_domain_domain_kind_key" },
      );
      for (const domain of [
        "@uni.example.test",
        "https://uni.example.test",
        "localhost",
        // Migration 0007: "*." only as an explicit leading prefix.
        "*uni.example.test",
        "*.*.uni.example.test",
        "a.*.example.test",
        "*.test",
      ]) {
        await expectPgError(
          db,
          (sp) => sp.insert(allowedEmailDomain).values({ domain, kind: "student" }),
          { code: CHECK, constraint: "allowed_email_domain_format_check" },
        );
      }
      await db.insert(allowedEmailDomain).values({ domain: "*.wild.example.test", kind: "staff" });
      await expectPgError(
        db,
        (sp) =>
          sp
            .insert(allowedEmailDomain)
            .values({ domain: "x.example.test", kind: "alumni" as never }),
        { code: BAD_ENUM },
      );
    }));

  it("system_setting: PK(key); key format checked; value required", () =>
    withRollback(async (db) => {
      await db.insert(systemSetting).values({ key: "test.probe", value: { a: 1 } });
      await expectPgError(
        db,
        (sp) => sp.insert(systemSetting).values({ key: "test.probe", value: 2 }),
        { code: UNIQUE, constraint: "system_setting_pkey" },
      );
      await expectPgError(
        db,
        (sp) => sp.insert(systemSetting).values({ key: "NoDots", value: 1 }),
        { code: CHECK, constraint: "system_setting_key_format_check" },
      );
      await expectPgError(
        db,
        (sp) =>
          sp.execute(sql`INSERT INTO system_setting (key, value) VALUES ('test.nullv', NULL)`),
        { code: NOT_NULL },
      );
    }));
});

// ---------------------------------------------------------------------------------------------
describe("P2-AC-2 student_profile and field_visibility_override", () => {
  it("enforces the plan.md §11.2 limits (bio 600, skills 30, other links 5, https)", () =>
    withRollback(async (db) => {
      const s = await makeStudent(db, (await makeCampus(db)).id);
      await db.insert(studentProfile).values({
        studentId: s.id,
        bio: "b".repeat(600),
        skills: Array.from({ length: 30 }, (_, i) => `skill${i}`),
        otherLinks: Array.from({ length: 5 }, (_, i) => ({
          label: `l${i}`,
          url: `https://x.test/${i}`,
        })),
        githubUrl: "https://github.com/test-user",
      });
      const set = (values: Partial<typeof studentProfile.$inferInsert>) => (sp: Executor) =>
        sp.update(studentProfile).set(values).where(eq(studentProfile.studentId, s.id));

      await expectPgError(db, set({ bio: "b".repeat(601) }), {
        code: CHECK,
        constraint: "student_profile_bio_length_check",
      });
      await expectPgError(db, set({ skills: Array.from({ length: 31 }, (_, i) => `s${i}`) }), {
        code: CHECK,
        constraint: "student_profile_skills_count_check",
      });
      await expectPgError(
        db,
        set({
          otherLinks: Array.from({ length: 6 }, () => ({ label: "x", url: "https://x.test" })),
        }),
        { code: CHECK, constraint: "student_profile_other_links_check" },
      );
      await expectPgError(db, set({ resumeUrl: "http://drive.example.test/r" }), {
        code: CHECK,
        constraint: "student_profile_resume_url_check",
      });
      await expectPgError(db, set({ linkedinUrl: "javascript:alert(1)" }), {
        code: CHECK,
        constraint: "student_profile_linkedin_url_check",
      });
    }));

  it("one profile per student (PK student_id) and unique auto-generated profile_slug", () =>
    withRollback(async (db) => {
      const campusRow = await makeCampus(db);
      const s = await makeStudent(db, campusRow.id, {
        fullName: "Aarav Sharma",
        rollNo: "R-SECRET-01",
        officialEmail: "secret01@students.mirai.test",
      });
      const [inserted] = await db
        .insert(studentProfile)
        .values({ studentId: s.id })
        .returning({ profileSlug: studentProfile.profileSlug });
      expect(inserted!.profileSlug).toMatch(/^aarav-sharma-[a-z0-9]{4}$/);
      expect(inserted!.profileSlug).not.toContain("secret");

      await expectPgError(db, (sp) => sp.insert(studentProfile).values({ studentId: s.id }), {
        code: UNIQUE,
        constraint: "student_profile_pkey",
      });

      const s2 = await makeStudent(db, campusRow.id, { fullName: "Aarav Sharma" });
      await expectPgError(
        db,
        (sp) =>
          sp
            .insert(studentProfile)
            .values({ studentId: s2.id, profileSlug: inserted!.profileSlug }),
        { code: UNIQUE, constraint: "student_profile_profile_slug_key" },
      );

      await expectPgError(
        db,
        (sp) => sp.insert(studentProfile).values({ studentId: s2.id, profileSlug: "BAD SLUG" }),
        { code: CHECK, constraint: "student_profile_profile_slug_check" },
      );
    }));

  it("field_visibility_override: one row per (student, field); audience enum enforced", () =>
    withRollback(async (db) => {
      const s = await makeStudent(db, (await makeCampus(db)).id);
      await db
        .insert(fieldVisibilityOverride)
        .values({ studentId: s.id, fieldKey: "student.resumeUrl", audience: "members" });
      await expectPgError(
        db,
        (sp) =>
          sp
            .insert(fieldVisibilityOverride)
            .values({ studentId: s.id, fieldKey: "student.resumeUrl", audience: "campus_admin" }),
        { code: UNIQUE, constraint: "field_visibility_override_student_field_key" },
      );
      await expectPgError(
        db,
        (sp) =>
          sp
            .insert(fieldVisibilityOverride)
            .values({ studentId: s.id, fieldKey: "student.bio", audience: "anonymous" as never }),
        { code: BAD_ENUM },
      );
    }));
});

// ---------------------------------------------------------------------------------------------
describe("plan.md §9.1 conventions", () => {
  it("updated_at is maintained by trigger on UPDATE", () =>
    withRollback(async (db) => {
      const past = new Date("2020-01-01T00:00:00Z");
      const c = await makeCampus(db, { createdAt: past, updatedAt: past });
      const [updated] = await db
        .update(campus)
        .set({ name: "TEST Renamed" })
        .where(eq(campus.id, c.id))
        .returning();
      expect(updated!.createdAt.toISOString()).toBe(past.toISOString());
      expect(updated!.updatedAt.getTime()).toBeGreaterThan(past.getTime());
    }));

  it("every timestamp column is timestamptz", async () => {
    const { rows } = await testOwnerPool().query<{ col: string }>(`
      SELECT table_name || '.' || column_name AS col FROM information_schema.columns
       WHERE table_schema = 'public' AND data_type = 'timestamp without time zone'`);
    expect(rows.map((r) => r.col)).toEqual([]);
  });

  it("every table with a campus_id column has an index led by campus_id", async () => {
    const { rows } = await testOwnerPool().query<{ table_name: string; indexed: boolean }>(`
      SELECT c.table_name,
             EXISTS (
               SELECT 1 FROM pg_index i
                 JOIN pg_class t ON t.oid = i.indrelid
                 JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = i.indkey[0]
                WHERE t.relname = c.table_name AND a.attname = 'campus_id'
             ) AS indexed
        FROM information_schema.columns c
       WHERE c.table_schema = 'public' AND c.column_name = 'campus_id'
       ORDER BY 1`);
    expect(rows.length).toBeGreaterThanOrEqual(3); // batch, student, audit_log
    expect(rows.filter((r) => !r.indexed).map((r) => r.table_name)).toEqual([]);
  });

  it("campus_id is NOT NULL on campus-owned tables (batch, student, work_item)", async () => {
    const { rows } = await testOwnerPool().query<{ table_name: string; is_nullable: string }>(`
      SELECT table_name, is_nullable FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name = 'campus_id'
         AND table_name IN ('batch', 'student', 'work_item') ORDER BY 1`);
    expect(rows).toEqual([
      { table_name: "batch", is_nullable: "NO" },
      { table_name: "student", is_nullable: "NO" },
      { table_name: "work_item", is_nullable: "NO" },
    ]);
  });

  it("no later-phase tables exist (scope control)", async () => {
    const { rows } = await testOwnerPool().query<{ t: string }>(
      `SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`,
    );
    // Tables delivered through Phase 23.2; automated ingestion remains deferred.
    expect(rows.map((r) => r.t)).toEqual([
      "academic_session",
      "account",
      "achievement",
      "activation_token",
      "adapter_health",
      "allowed_email_domain",
      "audit_log",
      "batch",
      "batch_session_year",
      "blog_post",
      "campus",
      "campus_blog_post",
      "certificate",
      "club",
      "club_membership",
      "codeforces_cursor",

      "coding_metrics_current",
      "coding_metrics_history",
      "enrolment",
      "event",
      "export_job",
      "external_account",
      "field_visibility_override",
      "gh_owner",
      "gh_pull_request",
      "gh_repository",
      "github_activity_current",
      "github_oauth_state",
      "hackathon_entry",
      "handle_conflict",
      "import_job",
      "import_job_row",
      "landing_card",
      "manual_stat_submission",
      "notification",
      "opportunity",
      "opportunity_bookmark",
      "opportunity_target_campus",
      "oss_evidence",
      "oss_metrics_current",
      "oss_policy_version",
      "oss_program",
      "platform_sync_state",
      "practice_category",
      "practice_content_version",
      "practice_topic",
      "presidents_meeting",
      "product",
      "product_member",
      "product_report",
      "product_review",
      "product_screenshot",
      "product_vote",
      "program",
      "project",
      "provider_request_clock",
      "rate_limit_bucket",
      "readiness_score_current",
      "readiness_snapshot",
      "readiness_snapshot_row",
      "role_assignment",
      "scoring_config_version",
      "section",
      "semester_result",
      "session",
      "student",
      "student_profile",
      "system_setting",
      "two_factor",
      "user",
      "verification",
      "work_item",
      "work_review",
      "worker_heartbeat",
    ]);
  });

  it("rate_limit_bucket enforces positive count, valid window bounds, and key length", () =>
    withRollback(async (db) => {
      const windowStart = new Date("2026-11-27T09:00:00.000Z");
      const expiresAt = new Date("2026-11-27T09:15:00.000Z");
      await db.insert(rateLimitBucket).values({
        key: "login:test",
        windowStart,
        count: 1,
        expiresAt,
      });

      await expectPgError(
        db,
        (sp) =>
          sp.insert(rateLimitBucket).values({
            key: "login:bad-count",
            windowStart,
            count: 0,
            expiresAt,
          }),
        { code: CHECK, constraint: "rate_limit_bucket_count_check" },
      );

      await expectPgError(
        db,
        (sp) =>
          sp.insert(rateLimitBucket).values({
            key: "login:bad-window",
            windowStart,
            count: 1,
            expiresAt: windowStart,
          }),
        { code: CHECK, constraint: "rate_limit_bucket_window_check" },
      );

      await expectPgError(
        db,
        (sp) =>
          sp.insert(rateLimitBucket).values({
            key: "",
            windowStart,
            count: 1,
            expiresAt,
          }),
        { code: CHECK, constraint: "rate_limit_bucket_key_length_check" },
      );
    }));

  it("import_job and import_job_row enforce SHA-256, 30-day retention bounds, row_no >= 1, and store no raw file", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const u = await makeUser(db);
      const now = new Date("2026-11-27T10:00:00.000Z");
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const retainUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const validSha = "a".repeat(64);

      const [job] = await db
        .insert(importJob)
        .values({
          kind: "students",
          campusId: c.id,
          createdBy: u.id,
          fileName: "batch.csv",
          fileSha256: validSha,
          expiresAt,
          retainUntil,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      expect(job?.status).toBe("validated");

      await expectPgError(
        db,
        (sp) =>
          sp.insert(importJob).values({
            kind: "students",
            campusId: c.id,
            createdBy: u.id,
            fileName: "bad-sha.csv",
            fileSha256: "not-hex",
            expiresAt,
            retainUntil,
            createdAt: now,
          }),
        { code: CHECK, constraint: "import_job_file_sha256_format_check" },
      );

      await expectPgError(
        db,
        (sp) =>
          sp.insert(importJob).values({
            kind: "students",
            campusId: c.id,
            createdBy: u.id,
            fileName: "bad-retain.csv",
            fileSha256: validSha,
            expiresAt,
            retainUntil: now,
            createdAt: now,
          }),
        { code: CHECK, constraint: "import_job_retain_until_check" },
      );

      await db.insert(importJobRow).values({
        jobId: job!.id,
        rowNo: 1,
        action: "create",
        parsed: { rollNo: "DEMO-001" },
      });

      await expectPgError(
        db,
        (sp) =>
          sp.insert(importJobRow).values({
            jobId: job!.id,
            rowNo: 0,
            action: "reject",
          }),
        { code: CHECK, constraint: "import_job_row_row_no_check" },
      );

      await expectPgError(
        db,
        (sp) =>
          sp.insert(importJobRow).values({
            jobId: job!.id,
            rowNo: 1,
            action: "unchanged",
          }),
        { code: UNIQUE, constraint: "import_job_row_job_row_no_key" },
      );
    }));
});

describe("P19 event schema", () => {
  it("enforces slug uniqueness, speakerConsent default, ends_at >= starts_at, and HTTPS URLs", () =>
    withRollback(async (db) => {
      const c = await makeCampus(db);
      const u = await makeUser(db);
      const startsAt = new Date("2026-12-10T10:00:00.000Z");
      const endsAt = new Date("2026-12-10T11:30:00.000Z");

      const [inserted] = await db
        .insert(event)
        .values({
          campusId: c.id,
          slug: "demo-campus-workshop",
          title: "DEMO Campus Workshop",
          descriptionMd: "Workshop description",
          registrationUrl: "https://events.mirai.test/register",
          startsAt,
          endsAt,
          category: "workshop",
          createdBy: u.id,
          updatedBy: u.id,
        })
        .returning();
      expect(inserted?.visibility).toBe("members");
      expect(inserted?.speakerConsent).toBe(false);

      await expectPgError(
        db,
        (sp) =>
          sp.insert(event).values({
            campusId: null,
            slug: "demo-campus-workshop",
            title: "Duplicate Slug",
            descriptionMd: "Desc",
            registrationUrl: "https://events.mirai.test/register",
            startsAt,
            endsAt,
            category: "webinar",
            createdBy: u.id,
            updatedBy: u.id,
          }),
        { code: UNIQUE, constraint: "event_slug_key" },
      );

      await expectPgError(
        db,
        (sp) =>
          sp.insert(event).values({
            campusId: null,
            slug: "bad-dates-event",
            title: "Bad Dates",
            descriptionMd: "Desc",
            registrationUrl: "https://events.mirai.test/register",
            startsAt: endsAt,
            endsAt: startsAt,
            category: "webinar",
            createdBy: u.id,
            updatedBy: u.id,
          }),
        { code: CHECK, constraint: "event_dates_check" },
      );

      await expectPgError(
        db,
        (sp) =>
          sp.insert(event).values({
            campusId: null,
            slug: "bad-reg-url-event",
            title: "Insecure URL",
            descriptionMd: "Desc",
            registrationUrl: "http://events.mirai.test/register",
            startsAt,
            endsAt,
            category: "webinar",
            createdBy: u.id,
            updatedBy: u.id,
          }),
        { code: CHECK, constraint: "event_registration_https_check" },
      );

      await expectPgError(
        db,
        (sp) =>
          sp.insert(event).values({
            campusId: null,
            slug: "bad-poster-url-event",
            title: "Insecure Poster",
            descriptionMd: "Desc",
            posterUrl: "http://events.mirai.test/poster.png",
            registrationUrl: "https://events.mirai.test/register",
            startsAt,
            endsAt,
            category: "webinar",
            createdBy: u.id,
            updatedBy: u.id,
          }),
        { code: CHECK, constraint: "event_poster_https_check" },
      );
    }));
});

describe("P19 club, club_membership, and landing_card schema", () => {
  it("enforces UNIQUE(campus_id, slug), PK(club_id, student_id), and landing_card link/image constraints", () =>
    withRollback(async (db) => {
      const c1 = await makeCampus(db);
      const c2 = await makeCampus(db);
      const s = await makeStudent(db, c1.id);
      const u = await makeUser(db);

      const [c1Club] = await db
        .insert(club)
        .values({
          campusId: c1.id,
          slug: "kaizen-tech",
          name: "Kaizen Tech",
          category: "technical",
          description: "Tech club",
        })
        .returning();
      expect(c1Club).toBeDefined();

      // Same slug on another campus is permitted.
      await expect(
        db.insert(club).values({
          campusId: c2.id,
          slug: "kaizen-tech",
          name: "Kaizen Tech",
          category: "technical",
          description: "Tech club",
        }),
      ).resolves.toBeDefined();

      // Same slug on the same campus is rejected.
      await expectPgError(
        db,
        (sp) =>
          sp.insert(club).values({
            campusId: c1.id,
            slug: "kaizen-tech",
            name: "Duplicate",
            category: "technical",
            description: "Dup",
          }),
        { code: UNIQUE, constraint: "club_campus_slug_key" },
      );

      await db.insert(clubMembership).values({ clubId: c1Club!.id, studentId: s.id });
      await expectPgError(
        db,
        (sp) => sp.insert(clubMembership).values({ clubId: c1Club!.id, studentId: s.id }),
        { code: UNIQUE, constraint: "club_membership_club_id_student_id_pk" },
      );

      await expectPgError(
        db,
        (sp) =>
          sp.insert(landingCard).values({
            title: "Bad link card",
            description: "Invalid protocol",
            link: "http://example.test/bad",
            order: 0,
            active: true,
            createdBy: u.id,
            updatedBy: u.id,
          }),
        { code: CHECK, constraint: "landing_card_link_check" },
      );

      await expectPgError(
        db,
        (sp) =>
          sp.insert(landingCard).values({
            title: "Bad image card",
            description: "Invalid image protocol",
            link: "/events",
            imageUrl: "http://cdn.mirai.test/img.png",
            order: 0,
            active: true,
            createdBy: u.id,
            updatedBy: u.id,
          }),
        { code: CHECK, constraint: "landing_card_image_https_check" },
      );

      await expect(
        db
          .insert(landingCard)
          .values({
            title: "Valid Card",
            description: "Internal path and HTTPS image",
            link: "/events",
            imageUrl: "https://cdn.mirai.test/img.png",
            order: 1,
            active: true,
            createdBy: u.id,
            updatedBy: u.id,
          })
          .returning(),
      ).resolves.toBeDefined();
    }));
});
