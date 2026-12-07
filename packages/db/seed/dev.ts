/**
 * `seed:dev`: DEMO data for local development and tests (G5). Idempotent: every row is upserted by
 * its natural key, so running it again changes no counts. Never run against production.
 */
import { and, eq, inArray, ne, sql } from "drizzle-orm";

import {
  academicSession,
  allowedEmailDomain,
  batch,
  batchSessionYear,
  campus,
  club,
  enrolment,
  externalAccount,
  program,
  section,
  student,
  studentProfile,
} from "../src/schema";
import {
  DEMO_BATCHES,
  DEMO_CAMPUSES,
  DEMO_CLUBS,
  DEMO_PROGRAM,
  DEMO_SECTIONS,
  DEMO_SESSION,
  DEMO_STAFF_DOMAIN,
  DEMO_STUDENT_COUNT,
  DEMO_STUDENT_DOMAIN,
  demoStudent,
} from "./demo-data";

import type { Executor } from "../src/client";

export type SeedSummary = Record<string, number>;

export const DEMO_BANNER = [
  "==================================================================",
  "  DEMO DATA: synthetic students, campuses and handles for local",
  "  development only. Emails use the reserved .test TLD. Never load",
  "  this into staging with real users, or into production.",
  "==================================================================",
].join("\n");

const excluded = (column: string) => sql.raw(`excluded."${column}"`);

export interface SeedDevOptions {
  readonly studentCount?: number;
}

export async function seedDev(db: Executor, options: SeedDevOptions = {}): Promise<SeedSummary> {
  const studentCount = options.studentCount ?? DEMO_STUDENT_COUNT;
  if (
    !Number.isInteger(studentCount) ||
    studentCount < 5 ||
    studentCount > 50_000 ||
    studentCount % DEMO_BATCHES.length !== 0
  )
    throw new RangeError("DEMO student count must be a multiple of five between 5 and 50000.");
  // Campuses (slug).
  const campuses = await db
    .insert(campus)
    .values(
      DEMO_CAMPUSES.map((c) => ({
        ...c,
        description: "DEMO campus record for local development.",
      })),
    )
    .onConflictDoUpdate({
      target: campus.slug,
      set: {
        name: excluded("name"),
        city: excluded("city"),
        state: excluded("state"),
        description: excluded("description"),
      },
    })
    .returning({ id: campus.id, slug: campus.slug });
  const campusId = new Map(campuses.map((c) => [c.slug, c.id]));

  // Current session (label). Clear any other "current" first: only one may be current.
  await db
    .update(academicSession)
    .set({ isCurrent: false })
    .where(and(eq(academicSession.isCurrent, true), ne(academicSession.label, DEMO_SESSION.label)));
  const [session] = await db
    .insert(academicSession)
    .values({ ...DEMO_SESSION, isCurrent: true })
    .onConflictDoUpdate({
      target: academicSession.label,
      set: { startsOn: excluded("starts_on"), endsOn: excluded("ends_on"), isCurrent: true },
    })
    .returning({ id: academicSession.id });

  // Program (code).
  const [prog] = await db
    .insert(program)
    .values(DEMO_PROGRAM)
    .onConflictDoUpdate({
      target: program.code,
      set: { name: excluded("name"), durationYears: excluded("duration_years") },
    })
    .returning({ id: program.id });

  // Batches (campus_id, program_id, start_year).
  const batchRows = await db
    .insert(batch)
    .values(
      DEMO_BATCHES.map((b) => ({
        campusId: campusId.get(b.campus)!,
        programId: prog!.id,
        startYear: b.startYear,
        endYear: b.startYear + DEMO_PROGRAM.durationYears,
        label: `${b.startYear}–${b.startYear + DEMO_PROGRAM.durationYears}`,
      })),
    )
    .onConflictDoUpdate({
      target: [batch.campusId, batch.programId, batch.startYear],
      set: { endYear: excluded("end_year"), label: excluded("label") },
    })
    .returning({ id: batch.id, campusId: batch.campusId, startYear: batch.startYear });
  const batchIds = DEMO_BATCHES.map(
    (b) =>
      batchRows.find((r) => r.campusId === campusId.get(b.campus) && r.startYear === b.startYear)!
        .id,
  );

  // Year of study per batch for the current session (batch_id, session_id).
  await db
    .insert(batchSessionYear)
    .values(
      DEMO_BATCHES.map((b, i) => ({
        batchId: batchIds[i]!,
        sessionId: session!.id,
        yearOfStudy: b.yearOfStudy,
      })),
    )
    .onConflictDoUpdate({
      target: [batchSessionYear.batchId, batchSessionYear.sessionId],
      set: { yearOfStudy: excluded("year_of_study") },
    });

  // Sections A and B per batch (batch_id, code).
  const sectionRows = await db
    .insert(section)
    .values(batchIds.flatMap((batchId) => DEMO_SECTIONS.map((code) => ({ batchId, code }))))
    .onConflictDoUpdate({
      target: [section.batchId, section.code],
      set: { code: excluded("code") },
    })
    .returning({ id: section.id, batchId: section.batchId, code: section.code });
  const sectionId = (batchId: string, code: string) =>
    sectionRows.find((s) => s.batchId === batchId && s.code === code)!.id;

  // Students (official_email), then profile, active enrolment and handles.
  const demo = Array.from({ length: studentCount }, (_, i) =>
    demoStudent(i + 1, studentCount / DEMO_BATCHES.length),
  );
  const studentRows: { id: string; email: string }[] = [];
  for (let offset = 0; offset < demo.length; offset += 500) {
    const chunk = demo.slice(offset, offset + 500);
    studentRows.push(
      ...(await db
        .insert(student)
        .values(
          chunk.map((d) => ({
            campusId: campusId.get(DEMO_BATCHES[d.batchIndex]!.campus)!,
            rollNo: d.rollNo,
            fullName: d.fullName,
            officialEmail: d.officialEmail,
          })),
        )
        .onConflictDoUpdate({
          target: student.officialEmail,
          set: { rollNo: excluded("roll_no"), fullName: excluded("full_name") },
        })
        .returning({ id: student.id, email: student.officialEmail })),
    );
  }
  const studentId = new Map(studentRows.map((s) => [s.email.toLowerCase(), s.id]));
  const idOf = (d: (typeof demo)[number]) => studentId.get(d.officialEmail)!;

  for (let offset = 0; offset < demo.length; offset += 500) {
    const chunk = demo.slice(offset, offset + 500);
    await db
      .insert(studentProfile)
      .values(chunk.map((d) => ({ studentId: idOf(d), ...d.profile })))
      .onConflictDoUpdate({
        target: studentProfile.studentId,
        set: {
          bio: excluded("bio"),
          skills: excluded("skills"),
          interests: excluded("interests"),
          track: excluded("track"),
          githubUrl: excluded("github_url"),
          linkedinUrl: excluded("linkedin_url"),
          resumeUrl: excluded("resume_url"),
          portfolioUrl: excluded("portfolio_url"),
        },
      });

    await db
      .insert(enrolment)
      .values(
        chunk.map((d) => {
          const batchId = batchIds[d.batchIndex]!;
          return {
            studentId: idOf(d),
            batchId,
            sectionId: sectionId(batchId, d.section),
            startsOn: `${DEMO_BATCHES[d.batchIndex]!.startYear}-08-01`,
            isActive: true,
            reason: "admission" as const,
          };
        }),
      )
      .onConflictDoUpdate({
        target: enrolment.studentId,
        targetWhere: sql`${enrolment.isActive}`,
        set: {
          batchId: excluded("batch_id"),
          sectionId: excluded("section_id"),
          startsOn: excluded("starts_on"),
        },
      });

    const accounts = chunk.flatMap((d) =>
      d.accounts.map((a) => ({
        studentId: idOf(d),
        platform: a.platform,
        handle: a.handle,
        handleNormalized: a.handle.toLowerCase(),
        profileUrl: a.profileUrl,
      })),
    );
    if (accounts.length > 0) {
      await db
        .insert(externalAccount)
        .values(accounts)
        .onConflictDoUpdate({
          target: [externalAccount.studentId, externalAccount.platform],
          targetWhere: sql`${externalAccount.active}`,
          set: {
            handle: excluded("handle"),
            handleNormalized: excluded("handle_normalized"),
            profileUrl: excluded("profile_url"),
          },
        });
    }
  }

  // Allowed email domains (domain, kind): the DEMO .test domains only.
  await db
    .insert(allowedEmailDomain)
    .values([
      { domain: DEMO_STUDENT_DOMAIN, kind: "student" },
      { domain: DEMO_STAFF_DOMAIN, kind: "staff" },
    ])
    .onConflictDoUpdate({
      target: [allowedEmailDomain.domain, allowedEmailDomain.kind],
      set: { active: true },
    });

  // DEMO clubs per campus (plan.md §2.4 legacy club names, DEMO seed only).
  await db
    .insert(club)
    .values(
      [...campusId.values()].flatMap((cId) =>
        DEMO_CLUBS.map((item) => ({
          campusId: cId,
          slug: item.slug,
          name: item.name,
          category: item.category,
          description: item.description,
          mentors: [],
        })),
      ),
    )
    .onConflictDoUpdate({
      target: [club.campusId, club.slug],
      set: {
        name: excluded("name"),
        category: excluded("category"),
        description: excluded("description"),
      },
    });

  return demoCounts(db, [...campusId.values()]);
}

/** Row counts of the DEMO dataset (for the script output and the idempotency test). */
export async function demoCounts(db: Executor, campusIds: string[]): Promise<SeedSummary> {
  const count = async (query: Promise<Array<{ n: number }>>) => (await query)[0]?.n ?? 0;
  const n = sql<number>`count(*)::int`;
  const demoStudents = db
    .select({ id: student.id })
    .from(student)
    .where(inArray(student.campusId, campusIds));
  return {
    campus: campusIds.length,
    academic_session: await count(
      db.select({ n }).from(academicSession).where(eq(academicSession.label, DEMO_SESSION.label)),
    ),
    program: await count(db.select({ n }).from(program).where(eq(program.code, DEMO_PROGRAM.code))),
    batch: await count(db.select({ n }).from(batch).where(inArray(batch.campusId, campusIds))),
    batch_session_year: await count(
      db
        .select({ n })
        .from(batchSessionYear)
        .innerJoin(batch, eq(batch.id, batchSessionYear.batchId))
        .where(inArray(batch.campusId, campusIds)),
    ),
    section: await count(
      db
        .select({ n })
        .from(section)
        .innerJoin(batch, eq(batch.id, section.batchId))
        .where(inArray(batch.campusId, campusIds)),
    ),
    student: await count(
      db.select({ n }).from(student).where(inArray(student.campusId, campusIds)),
    ),
    student_profile: await count(
      db.select({ n }).from(studentProfile).where(inArray(studentProfile.studentId, demoStudents)),
    ),
    enrolment: await count(
      db.select({ n }).from(enrolment).where(inArray(enrolment.studentId, demoStudents)),
    ),
    external_account: await count(
      db
        .select({ n })
        .from(externalAccount)
        .where(inArray(externalAccount.studentId, demoStudents)),
    ),
    allowed_email_domain: await count(
      db
        .select({ n })
        .from(allowedEmailDomain)
        .where(inArray(allowedEmailDomain.domain, [DEMO_STUDENT_DOMAIN, DEMO_STAFF_DOMAIN])),
    ),
    club: await count(db.select({ n }).from(club).where(inArray(club.campusId, campusIds))),
  };
}
