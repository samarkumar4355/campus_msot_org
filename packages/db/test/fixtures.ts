/**
 * Minimal row builders for integration tests. Every value is synthetic and uses the reserved
 * `.test` TLD (G5). Call inside `withRollback` so nothing persists.
 */
import { newId } from "../src/id";
import {
  academicSession,
  batch,
  campus,
  externalAccount,
  program,
  section,
  student,
  user,
} from "../src/schema";

import type { Executor } from "./harness";

let counter = 0;
const next = () => (++counter).toString().padStart(4, "0");

export async function makeCampus(
  db: Executor,
  overrides: Partial<typeof campus.$inferInsert> = {},
) {
  const n = next();
  const [row] = await db
    .insert(campus)
    .values({ slug: `test-campus-${n}`, name: `TEST Campus ${n}`, ...overrides })
    .returning();
  return row!;
}

export async function makeProgram(db: Executor) {
  const n = next();
  const [row] = await db
    .insert(program)
    .values({ code: `TEST-${n}`, name: `TEST Program ${n}`, durationYears: 4 })
    .returning();
  return row!;
}

export async function makeBatch(
  db: Executor,
  campusId: string,
  overrides: Partial<typeof batch.$inferInsert> = {},
) {
  const startYear = overrides.startYear ?? 2000 + (counter % 90);
  next();
  const [row] = await db
    .insert(batch)
    .values({
      campusId,
      startYear,
      endYear: startYear + 4,
      label: `${startYear}–${startYear + 4}`,
      ...overrides,
    })
    .returning();
  return row!;
}

export async function makeSection(db: Executor, batchId: string, code = "A") {
  const [row] = await db.insert(section).values({ batchId, code }).returning();
  return row!;
}

export async function makeSession(
  db: Executor,
  overrides: Partial<typeof academicSession.$inferInsert> = {},
) {
  const n = next();
  const [row] = await db
    .insert(academicSession)
    .values({ label: `T-${n}`, startsOn: "2026-07-01", endsOn: "2027-06-30", ...overrides })
    .returning();
  return row!;
}

export async function makeStudent(
  db: Executor,
  campusId: string,
  overrides: Partial<typeof student.$inferInsert> = {},
) {
  const n = next();
  const [row] = await db
    .insert(student)
    .values({
      campusId,
      rollNo: `TROLL${n}`,
      fullName: `TEST Student ${n}`,
      officialEmail: `test.student${n}@students.example.test`,
      ...overrides,
    })
    .returning();
  return row!;
}

export async function makeExternalAccount(
  db: Executor,
  studentId: string,
  overrides: Partial<typeof externalAccount.$inferInsert> = {},
) {
  const handle = overrides.handle ?? `handle${next()}`;
  const [row] = await db
    .insert(externalAccount)
    .values({
      studentId,
      platform: "codeforces",
      handle,
      handleNormalized: handle.toLowerCase(),
      profileUrl: `https://codeforces.com/profile/${handle}`,
      ...overrides,
    })
    .returning();
  return row!;
}

export { newId };

/** A Better Auth `user` row (no credential). Emails use the reserved `.test` TLD. */
export async function makeUser(db: Executor, overrides: Partial<typeof user.$inferInsert> = {}) {
  const n = next();
  const [row] = await db
    .insert(user)
    .values({ name: `TEST User ${n}`, email: `test.user${n}@staff.example.test`, ...overrides })
    .returning();
  return row!;
}
