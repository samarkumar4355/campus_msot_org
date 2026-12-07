import { and, eq, sql } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import {
  enforceAdminSessionLimits,
  getActiveGrantsForUser,
  getActiveSession,
  getAuth,
  MfaRequiredError,
  requireMfaSatisfied,
  revokeSession,
  touchSessionActivity,
  type ActiveGrant,
  type ActiveSession,
  type Auth,
} from "../auth";
import { getSetting } from "../settings";

import type {
  AnonymousViewer,
  AuthenticatedViewer,
  Viewer,
  ViewerGrant,
  ViewerStudent,
} from "./types";

export const ANONYMOUS_VIEWER: AnonymousViewer = {
  authenticated: false,
  userId: null,
  emailVerified: false,
  twoFactorEnabled: false,
  grants: [],
};

export interface ProfileCompletenessInput {
  readonly fullName: string | null | undefined;
  readonly officialEmail: string | null | undefined;
  readonly campusId: string | null | undefined;
  readonly rollNo: string | null | undefined;
  readonly batchId: string | null | undefined;
  readonly status: ViewerStudent["status"] | null | undefined;
  readonly githubUrl: string | null | undefined;
  readonly linkedinUrl: string | null | undefined;
  readonly resumeUrl: string | null | undefined;
  readonly leetcodeHandle: string | null | undefined;
  /**
   * Set when the student finishes onboarding (Phase 10, plan.md §6.3 step 5). Optional so the
   * completion *percentage* can be computed without it.
   */
  readonly profileCompletedAt?: Date | null | undefined;
}

function hasText(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export const PROF01_FIELD_COUNT = 9;

/**
 * Compute PROF-01 profile completion percentage (0..100) from the 9 PROF-01 fields that exist in
 * the schema (`fullName`, `officialEmail`, `campusId`, `rollNo`, `batchId`, `githubUrl`,
 * `linkedinUrl`, `resumeUrl`, `leetcodeHandle`). Grows in Phase 10 as students complete profiles.
 */
export function computeProfileCompletionPercent(
  input: Omit<ProfileCompletenessInput, "status">,
): number {
  const filled = [
    input.fullName,
    input.officialEmail,
    input.campusId,
    input.rollNo,
    input.batchId,
    input.githubUrl,
    input.linkedinUrl,
    input.resumeUrl,
    input.leetcodeHandle,
  ].filter(hasText).length;
  return Math.round((filled * 100) / PROF01_FIELD_COUNT);
}

/**
 * Compute PROF-01 profile completeness, the profile gate (plan.md §3.3, §4.4 layer 2, §6.3):
 * an active roster student with name, email, campus, batch and roll number, a GitHub URL, LinkedIn
 * URL, Resume URL and LeetCode handle, **and** a finished onboarding (`profile_completed_at`).
 * Removing a required field later (e.g. an admin clears a wrong handle) closes the gate again.
 */
export function computeProfileComplete(input: ProfileCompletenessInput): boolean {
  if (input.status !== "active") return false;
  if (!input.profileCompletedAt) return false;
  return computeProfileCompletionPercent(input) === 100;
}

function toViewerGrants(grants: readonly ActiveGrant[]): ViewerGrant[] {
  const result: ViewerGrant[] = [];
  for (const grant of grants) {
    if (grant.revokedAt !== null) continue;
    if (grant.role === "campus_admin") {
      if (!grant.campusId || !grant.title) {
        throw new Error(`Invalid campus_admin grant ${grant.id}: missing campusId or title`);
      }
      result.push({
        id: grant.id,
        role: "campus_admin",
        campusId: grant.campusId,
        title: grant.title,
      });
    } else if (grant.role === "super_admin") {
      result.push({ id: grant.id, role: "super_admin", campusId: null, title: null });
    } else {
      result.push({ id: grant.id, role: "content_editor", campusId: null, title: null });
    }
  }
  return result;
}

async function loadViewerStudent(db: Executor, userId: string): Promise<ViewerStudent | undefined> {
  const [studentRow] = await db
    .select({
      id: schema.student.id,
      campusId: schema.student.campusId,
      rollNo: schema.student.rollNo,
      fullName: schema.student.fullName,
      officialEmail: schema.student.officialEmail,
      status: schema.student.status,
    })
    .from(schema.student)
    .where(eq(schema.student.userId, userId))
    .limit(1);

  if (!studentRow) return undefined;

  const [enrolmentRow] = await db
    .select({
      batchId: schema.enrolment.batchId,
      sectionId: schema.enrolment.sectionId,
    })
    .from(schema.enrolment)
    .where(and(eq(schema.enrolment.studentId, studentRow.id), eq(schema.enrolment.isActive, true)))
    .limit(1);

  const [profileRow] = await db
    .select({
      githubUrl: schema.studentProfile.githubUrl,
      linkedinUrl: schema.studentProfile.linkedinUrl,
      resumeUrl: schema.studentProfile.resumeUrl,
      profileCompletedAt: schema.studentProfile.profileCompletedAt,
    })
    .from(schema.studentProfile)
    .where(eq(schema.studentProfile.studentId, studentRow.id))
    .limit(1);

  const [leetcodeRow] = await db
    .select({
      handleNormalized: schema.externalAccount.handleNormalized,
    })
    .from(schema.externalAccount)
    .where(
      and(
        eq(schema.externalAccount.studentId, studentRow.id),
        eq(schema.externalAccount.platform, "leetcode"),
        eq(schema.externalAccount.active, true),
      ),
    )
    .limit(1);

  const batchId = enrolmentRow?.batchId ?? null;
  const sectionId = enrolmentRow?.sectionId ?? null;
  const profileComplete = computeProfileComplete({
    fullName: studentRow.fullName,
    officialEmail: studentRow.officialEmail,
    campusId: studentRow.campusId,
    rollNo: studentRow.rollNo,
    batchId,
    status: studentRow.status,
    githubUrl: profileRow?.githubUrl,
    linkedinUrl: profileRow?.linkedinUrl,
    resumeUrl: profileRow?.resumeUrl,
    leetcodeHandle: leetcodeRow?.handleNormalized,
    profileCompletedAt: profileRow?.profileCompletedAt ?? null,
  });

  return {
    id: studentRow.id,
    campusId: studentRow.campusId,
    rollNo: studentRow.rollNo,
    status: studentRow.status,
    batchId,
    sectionId,
    profileComplete,
  };
}

export interface ViewerResolutionDeps {
  readonly getActiveGrants: (userId: string) => Promise<readonly ActiveGrant[]>;
  readonly revokeSession: (sessionId: string) => Promise<boolean>;
  readonly touchSessionActivity: (session: {
    id: string;
    lastActiveAt: Date | null;
  }) => Promise<boolean>;
  readonly loadStudent: (userId: string) => Promise<ViewerStudent | undefined>;
  /**
   * `security.requireMfaForCampusAdmins` (Phase 7). Only consulted for a campus admin who has not
   * enrolled TOTP; omitted in unit tests (= not required).
   */
  readonly campusAdminMfaRequired?: () => Promise<boolean>;
}

/**
 * Pure-ish pipeline used by `getViewer()` and unit tests: verifies admin session timeouts,
 * revokes expired admin sessions, enforces Super Admin TOTP MFA, refreshes activity timestamp, and
 * loads the linked student record.
 */
export async function resolveViewerFromSession(
  activeSession: ActiveSession | null,
  deps: ViewerResolutionDeps,
  now: Date = new Date(),
): Promise<Viewer> {
  if (!activeSession) return ANONYMOUS_VIEWER;

  const grants = await deps.getActiveGrants(activeSession.user.id);
  const lastActiveAt = activeSession.session.lastActiveAt ?? null;
  const sessionCheck = enforceAdminSessionLimits(
    { createdAt: activeSession.session.createdAt, lastActiveAt },
    grants,
    now,
  );
  if (!sessionCheck.ok) {
    await deps.revokeSession(activeSession.session.id);
    return ANONYMOUS_VIEWER;
  }

  requireMfaSatisfied({
    twoFactorEnabled: activeSession.user.twoFactorEnabled === true,
    grants,
  });
  // HQ can require TOTP for campus admins (plan.md §10.1 item 4): until they enrol, they are held
  // at /mfa/setup exactly like a Super Admin without TOTP.
  if (
    activeSession.user.twoFactorEnabled !== true &&
    grants.some((grant) => grant.role === "campus_admin" && grant.revokedAt === null) &&
    deps.campusAdminMfaRequired &&
    (await deps.campusAdminMfaRequired())
  ) {
    throw new MfaRequiredError(
      "Two-factor authentication enrolment is required for campus admins.",
    );
  }

  await deps.touchSessionActivity({ id: activeSession.session.id, lastActiveAt });

  const student = await deps.loadStudent(activeSession.user.id);
  const viewerGrants = toViewerGrants(grants);

  const viewer: AuthenticatedViewer = {
    authenticated: true,
    userId: activeSession.user.id,
    email: activeSession.user.email,
    name: activeSession.user.name,
    emailVerified: activeSession.user.emailVerified,
    twoFactorEnabled: activeSession.user.twoFactorEnabled === true,
    session: {
      id: activeSession.session.id,
      createdAt: activeSession.session.createdAt,
      lastActiveAt,
      reauthAt: activeSession.session.reauthAt ?? null,
    },
    ...(student ? { student } : {}),
    grants: viewerGrants,
  };

  return viewer;
}

export interface GetViewerOptions {
  readonly headers?: Headers | null;
  readonly auth?: Auth;
  readonly db?: Executor;
  readonly now?: Date;
}

/**
 * Resolve the current {@link Viewer} from request headers:
 * session → user → admin session caps → mandatory Super Admin TOTP → activity touch →
 * linked student (campus, active enrolment batch/section, status, PROF-01 completeness) → grants.
 */
export async function getViewer(options: GetViewerOptions = {}): Promise<Viewer> {
  if (!options.headers) return ANONYMOUS_VIEWER;
  const db = options.db ?? getDb();
  const auth = options.auth ?? getAuth();
  const now = options.now ?? new Date();

  const activeSession = await getActiveSession(auth, options.headers);
  const viewer = await resolveViewerFromSession(
    activeSession,
    {
      getActiveGrants: (userId) => getActiveGrantsForUser(db, userId),
      revokeSession: (sessionId) => revokeSession(db, sessionId),
      touchSessionActivity: (session) => touchSessionActivity(db, session, now),
      loadStudent: (userId) => loadViewerStudent(db, userId),
      campusAdminMfaRequired: () => getSetting(db, "security.requireMfaForCampusAdmins"),
    },
    now,
  );
  if (viewer.authenticated) {
    await db.execute(sql`UPDATE "user" SET
      last_login_at = greatest(last_login_at, ${viewer.session.createdAt.toISOString()}::timestamptz),
      last_activity_at = greatest(last_activity_at, ${now.toISOString()}::timestamptz)
      WHERE id = ${viewer.userId} AND (last_login_at IS NULL OR last_login_at < ${viewer.session.createdAt.toISOString()}::timestamptz
        OR last_activity_at IS NULL OR last_activity_at < ${now.toISOString()}::timestamptz - interval '1 minute')`);
  }
  return viewer;
}
