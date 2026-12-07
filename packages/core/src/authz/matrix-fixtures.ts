/**
 * Canonical authorization matrix integration fixtures (Prompt 5.5, plan.md §10.3).
 * Creates campuses G & J, cohorts, and the 9 baseline actors (`anon`, `stuG1`, `stuG2`, `stuG3`,
 * `stuJ1`, `caG`, `presG`, `caJ`, `sa`) backed by real Postgres rows and Better Auth sessions.
 * The `editor` fixture is deferred with the practice CMS (DS-6, prompts.md §12).
 */
import { randomBytes } from "node:crypto";

import { schema, type Executor } from "@campus-msot/db";
import {
  makeBatch,
  makeCampus,
  makeSection,
  makeStudent,
  makeUser,
} from "@campus-msot/db/test-fixtures";

import { createAuth, type Auth } from "../auth";
import { createLogger } from "../log";
import {
  ANONYMOUS_VIEWER,
  campusAdminAudience,
  getViewer,
  type Audience,
  type Viewer,
} from "./index";

export const AUTHZ_FIXTURE_IDS = [
  "anon",
  "stuG1",
  "stuG2",
  "stuG3",
  "stuJ1",
  "caG",
  "presG",
  "caJ",
  "sa",
] as const;

export type AuthzFixtureId = (typeof AUTHZ_FIXTURE_IDS)[number];

export interface AuthzFixtureEntry {
  readonly id: AuthzFixtureId;
  readonly viewer: Viewer;
  readonly audience: Audience;
  readonly headers: Headers;
  readonly cookie: string | null;
  readonly userId: string | null;
  readonly studentId: string | null;
  readonly campusId: string | null;
  readonly batchId: string | null;
}

export interface AuthzFixtureSet {
  readonly auth: Auth;
  readonly baseURL: string;
  readonly campuses: {
    readonly G: typeof schema.campus.$inferSelect;
    readonly J: typeof schema.campus.$inferSelect;
    readonly inactive: typeof schema.campus.$inferSelect;
  };
  readonly batches: {
    readonly G1: typeof schema.batch.$inferSelect;
    readonly G2: typeof schema.batch.$inferSelect;
    readonly J1: typeof schema.batch.$inferSelect;
  };
  readonly sections: {
    readonly G1A: typeof schema.section.$inferSelect;
    readonly G2A: typeof schema.section.$inferSelect;
    readonly J1A: typeof schema.section.$inferSelect;
  };
  readonly fixtures: Readonly<Record<AuthzFixtureId, AuthzFixtureEntry>>;
}

const DEFAULT_BASE_URL = "http://localhost:3000";
export const AUTHZ_FIXTURE_PASSWORD = "matrix-test-passphrase-2026";
const silentLogger = createLogger({ name: "authz-matrix-fixtures", level: "silent" });

async function createSignedInSession(
  db: Executor,
  auth: Auth,
  baseURL: string,
  options: {
    readonly name: string;
    readonly email: string;
    readonly ipOctet: number;
  },
) {
  const userRow = await makeUser(db, {
    name: options.name,
    email: options.email.toLowerCase(),
    emailVerified: true,
    status: "active",
    twoFactorEnabled: false,
  });
  const ctx = await auth.$context;
  await db.insert(schema.account).values({
    userId: userRow.id,
    accountId: userRow.id,
    providerId: "credential",
    password: await ctx.password.hash(AUTHZ_FIXTURE_PASSWORD),
  });

  // Grant fixtures enroll MFA after credential sign-in; real MFA challenges have separate E2E.
  const signInRes = await auth.handler(
    new Request(`${baseURL}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: baseURL,
        "x-forwarded-for": `203.0.113.${options.ipOctet}`,
        "user-agent": "authz-matrix-fixture",
      },
      body: JSON.stringify({
        email: options.email.toLowerCase(),
        password: AUTHZ_FIXTURE_PASSWORD,
      }),
    }),
  );

  const cookiePair = (signInRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

  return { userRow, cookiePair };
}

async function seedCompleteStudent(
  db: Executor,
  options: {
    readonly userId: string;
    readonly campusId: string;
    readonly batchId: string;
    readonly sectionId: string;
    readonly rollNo: string;
    readonly fullName: string;
    readonly email: string;
    readonly handle: string;
  },
) {
  const stu = await makeStudent(db, options.campusId, {
    userId: options.userId,
    rollNo: options.rollNo,
    fullName: options.fullName,
    officialEmail: options.email.toLowerCase(),
    phone: "+919900001234",
    status: "active",
    activatedAt: new Date(),
  });

  await db.insert(schema.enrolment).values({
    studentId: stu.id,
    batchId: options.batchId,
    sectionId: options.sectionId,
    startsOn: "2026-07-01",
    isActive: true,
    reason: "admission",
  });

  await db.insert(schema.studentProfile).values({
    studentId: stu.id,
    bio: `Bio for ${options.fullName}`,
    skills: ["TypeScript", "PostgreSQL"],
    githubUrl: `https://github.com/${options.handle}`,
    linkedinUrl: `https://www.linkedin.com/in/${options.handle}`,
    resumeUrl: `https://files.example.test/resumes/${options.handle}.pdf`,
    profileCompletedAt: new Date(),
  });

  await db.insert(schema.externalAccount).values({
    studentId: stu.id,
    platform: "leetcode",
    handle: options.handle,
    handleNormalized: options.handle.toLowerCase(),
    profileUrl: `https://leetcode.com/u/${options.handle}/`,
    active: true,
  });

  return stu;
}

function audienceForFixture(viewer: Viewer): Audience {
  if (!viewer.authenticated) return "anonymous";
  if (viewer.grants.some((g) => g.role === "super_admin")) return "super_admin";
  const caGrant = viewer.grants.find((g) => g.role === "campus_admin");
  if (caGrant) return campusAdminAudience(caGrant);
  return "members";
}

/**
 * Seed the canonical 9-actor authorization fixture set inside a transaction (`withAuthzRollback`).
 */
export async function seedAuthzFixtures(
  db: Executor,
  options: { readonly baseURL?: string; readonly secret?: string } = {},
): Promise<AuthzFixtureSet> {
  const baseURL = options.baseURL ?? DEFAULT_BASE_URL;
  const secret = options.secret ?? randomBytes(32).toString("base64");
  const auth = createAuth({
    db,
    secret,
    baseURL,
    nodeEnv: "development",
    logger: silentLogger,
  });

  const campusG = await makeCampus(db, {
    slug: "ghaziabad",
    name: "Mirai Ghaziabad",
    displayLabel: "Mirai Ghaziabad",
    city: "Ghaziabad",
    state: "Uttar Pradesh",
    description: "Ghaziabad flagship campus",
    status: "active",
    settings: { internalOnlyFlag: true },
  });
  const campusJ = await makeCampus(db, {
    slug: "jaipur",
    name: "Mirai Jaipur",
    displayLabel: "Mirai Jaipur",
    city: "Jaipur",
    state: "Rajasthan",
    description: "Jaipur campus",
    status: "active",
    settings: { internalOnlyFlag: true },
  });
  const campusInactive = await makeCampus(db, {
    slug: "matrix-inactive",
    name: "Mirai Archived",
    status: "inactive",
  });

  const batchG1 = await makeBatch(db, campusG.id, {
    startYear: 2026,
    endYear: 2030,
    label: "2026-2030",
  });
  const batchG2 = await makeBatch(db, campusG.id, {
    startYear: 2025,
    endYear: 2029,
    label: "2025-2029",
  });
  const batchJ1 = await makeBatch(db, campusJ.id, {
    startYear: 2026,
    endYear: 2030,
    label: "2026-2030",
  });

  const secG1A = await makeSection(db, batchG1.id, "A");
  const secG2A = await makeSection(db, batchG2.id, "A");
  const secJ1A = await makeSection(db, batchJ1.id, "A");

  // Sign in all 8 authenticated actors sequentially on the single rollback transaction connection.
  const uStuG1 = await createSignedInSession(db, auth, baseURL, {
    name: "Matrix Student G1",
    email: "stug1@students.mirai.test",
    ipOctet: 21,
  });
  const uStuG2 = await createSignedInSession(db, auth, baseURL, {
    name: "Matrix Student G2",
    email: "stug2@students.mirai.test",
    ipOctet: 22,
  });
  const uStuG3 = await createSignedInSession(db, auth, baseURL, {
    name: "Matrix Student G3",
    email: "stug3@students.mirai.test",
    ipOctet: 23,
  });
  const uStuJ1 = await createSignedInSession(db, auth, baseURL, {
    name: "Matrix Student J1",
    email: "stuj1@students.mirai.test",
    ipOctet: 24,
  });
  const uCaG = await createSignedInSession(db, auth, baseURL, {
    name: "Matrix Campus Admin G",
    email: "cag@staff.mirai.test",
    ipOctet: 25,
  });
  const uPresG = await createSignedInSession(db, auth, baseURL, {
    name: "Matrix President G",
    email: "presg@students.mirai.test",
    ipOctet: 26,
  });
  const uCaJ = await createSignedInSession(db, auth, baseURL, {
    name: "Matrix Campus Admin J",
    email: "caj@staff.mirai.test",
    ipOctet: 27,
  });
  const uSa = await createSignedInSession(db, auth, baseURL, {
    name: "Matrix Super Admin",
    email: "sa@hq.mirai.test",
    ipOctet: 28,
  });

  const stuG1 = await seedCompleteStudent(db, {
    userId: uStuG1.userRow.id,
    campusId: campusG.id,
    batchId: batchG1.id,
    sectionId: secG1A.id,
    rollNo: "MTX-G-001",
    fullName: "Matrix Student G1",
    email: "stug1@students.mirai.test",
    handle: "mtx_stug1",
  });
  const stuG2 = await seedCompleteStudent(db, {
    userId: uStuG2.userRow.id,
    campusId: campusG.id,
    batchId: batchG1.id,
    sectionId: secG1A.id,
    rollNo: "MTX-G-002",
    fullName: "Matrix Student G2",
    email: "stug2@students.mirai.test",
    handle: "mtx_stug2",
  });
  const stuG3 = await seedCompleteStudent(db, {
    userId: uStuG3.userRow.id,
    campusId: campusG.id,
    batchId: batchG2.id,
    sectionId: secG2A.id,
    rollNo: "MTX-G-003",
    fullName: "Matrix Student G3",
    email: "stug3@students.mirai.test",
    handle: "mtx_stug3",
  });
  const stuJ1 = await seedCompleteStudent(db, {
    userId: uStuJ1.userRow.id,
    campusId: campusJ.id,
    batchId: batchJ1.id,
    sectionId: secJ1A.id,
    rollNo: "MTX-J-001",
    fullName: "Matrix Student J1",
    email: "stuj1@students.mirai.test",
    handle: "mtx_stuj1",
  });
  const presStudent = await seedCompleteStudent(db, {
    userId: uPresG.userRow.id,
    campusId: campusG.id,
    batchId: batchG1.id,
    sectionId: secG1A.id,
    rollNo: "MTX-G-099",
    fullName: "Matrix President G",
    email: "presg@students.mirai.test",
    handle: "mtx_presg",
  });

  // Role grants for caG, presG (dual student + president), caJ, and sa
  await db.insert(schema.roleAssignment).values([
    {
      userId: uCaG.userRow.id,
      role: "campus_admin",
      campusId: campusG.id,
      title: "campus_manager",
    },
    {
      userId: uPresG.userRow.id,
      role: "campus_admin",
      campusId: campusG.id,
      title: "president",
    },
    {
      userId: uCaJ.userRow.id,
      role: "campus_admin",
      campusId: campusJ.id,
      title: "campus_manager",
    },
    {
      userId: uSa.userRow.id,
      role: "super_admin",
    },
  ]);

  // Mark TOTP enrolled for `sa` now that the genuine session cookie is issued
  const { eq } = await import("drizzle-orm");
  await db.insert(schema.twoFactor).values({
    userId: uSa.userRow.id,
    secret: "matrix-encrypted-totp-secret-placeholder",
    backupCodes: "matrix-encrypted-backup-codes-placeholder",
  });
  await db
    .update(schema.user)
    .set({ twoFactorEnabled: true })
    .where(eq(schema.user.id, uSa.userRow.id));

  async function resolveEntry(
    id: Exclude<AuthzFixtureId, "anon">,
    cookiePair: string,
    userId: string,
    meta: { studentId: string | null; campusId: string | null; batchId: string | null },
  ): Promise<AuthzFixtureEntry> {
    const hdrs = new Headers({ cookie: cookiePair });
    const viewer = await getViewer({ auth, headers: hdrs, db });
    if (!viewer.authenticated) {
      throw new Error(`Failed to resolve authenticated viewer for fixture "${id}".`);
    }
    return {
      id,
      viewer,
      audience: audienceForFixture(viewer),
      headers: hdrs,
      cookie: cookiePair,
      userId,
      ...meta,
    };
  }

  const eStuG1 = await resolveEntry("stuG1", uStuG1.cookiePair, uStuG1.userRow.id, {
    studentId: stuG1.id,
    campusId: campusG.id,
    batchId: batchG1.id,
  });
  const eStuG2 = await resolveEntry("stuG2", uStuG2.cookiePair, uStuG2.userRow.id, {
    studentId: stuG2.id,
    campusId: campusG.id,
    batchId: batchG1.id,
  });
  const eStuG3 = await resolveEntry("stuG3", uStuG3.cookiePair, uStuG3.userRow.id, {
    studentId: stuG3.id,
    campusId: campusG.id,
    batchId: batchG2.id,
  });
  const eStuJ1 = await resolveEntry("stuJ1", uStuJ1.cookiePair, uStuJ1.userRow.id, {
    studentId: stuJ1.id,
    campusId: campusJ.id,
    batchId: batchJ1.id,
  });
  const eCaG = await resolveEntry("caG", uCaG.cookiePair, uCaG.userRow.id, {
    studentId: null,
    campusId: campusG.id,
    batchId: null,
  });
  const ePresG = await resolveEntry("presG", uPresG.cookiePair, uPresG.userRow.id, {
    studentId: presStudent.id,
    campusId: campusG.id,
    batchId: batchG1.id,
  });
  const eCaJ = await resolveEntry("caJ", uCaJ.cookiePair, uCaJ.userRow.id, {
    studentId: null,
    campusId: campusJ.id,
    batchId: null,
  });
  const eSa = await resolveEntry("sa", uSa.cookiePair, uSa.userRow.id, {
    studentId: null,
    campusId: null,
    batchId: null,
  });

  const eAnon: AuthzFixtureEntry = {
    id: "anon",
    viewer: ANONYMOUS_VIEWER,
    audience: "anonymous",
    headers: new Headers(),
    cookie: null,
    userId: null,
    studentId: null,
    campusId: null,
    batchId: null,
  };

  return {
    auth,
    baseURL,
    campuses: { G: campusG, J: campusJ, inactive: campusInactive },
    batches: { G1: batchG1, G2: batchG2, J1: batchJ1 },
    sections: { G1A: secG1A, G2A: secG2A, J1A: secJ1A },
    fixtures: {
      anon: eAnon,
      stuG1: eStuG1,
      stuG2: eStuG2,
      stuG3: eStuG3,
      stuJ1: eStuJ1,
      caG: eCaG,
      presG: ePresG,
      caJ: eCaJ,
      sa: eSa,
    },
  };
}
