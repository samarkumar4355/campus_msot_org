/**
 * Authorization core DB integration tests (Prompt 5.2): `getViewer()` against Postgres session,
 * `role_assignment`, `student`, `enrolment`, `student_profile`, `external_account`, and `scopeFor()`
 * reading DS-3 `system_setting` rows.
 */
import { randomBytes } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { makeBatch, makeCampus, makeStudent, makeUser } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { createAuth, MfaRequiredError } from "../auth";
import { createLogger } from "../log";
import { setSetting } from "../settings";
import { ANONYMOUS_VIEWER, getViewer, scopeFor } from "./index";

const BASE_URL = "http://localhost:3000";
const SECRET = randomBytes(32).toString("base64");
const PASSWORD = "correct-horse-battery";
const silent = createLogger({ name: "authz-int-test", level: "silent" });

async function signInHeaders(
  db: Executor,
  email: string,
  options: { twoFactorEnabled?: boolean } = {},
) {
  const auth = createAuth({
    db,
    secret: SECRET,
    baseURL: BASE_URL,
    nodeEnv: "development",
    logger: silent,
  });
  const u = await makeUser(db, {
    email,
    emailVerified: true,
    status: "active",
    twoFactorEnabled: options.twoFactorEnabled ?? false,
  });
  const ctx = await auth.$context;
  await db.insert(schema.account).values({
    userId: u.id,
    accountId: u.id,
    providerId: "credential",
    password: await ctx.password.hash(PASSWORD),
  });

  const signInRes = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE_URL,
        "x-forwarded-for": "203.0.113.10",
        "user-agent": "vitest",
      },
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  );
  const rawCookie = signInRes.headers.get("set-cookie") ?? "";
  const cookiePair = rawCookie.split(";")[0] ?? "";
  return {
    auth,
    user: u,
    headers: new Headers({ cookie: cookiePair }),
  };
}

describe("getViewer() and scopeFor() integration", () => {
  it("loads linked student + active enrolment and computes PROF-01 completeness", () =>
    withRollback(async (tx) => {
      const campus = await makeCampus(tx, { slug: "authz-g", name: "Campus G" });
      const batch = await makeBatch(tx, campus.id, { startYear: 2026 });
      const { auth, user, headers } = await signInHeaders(tx, "stu.authz@students.mirai.test");

      const stu = await makeStudent(tx, campus.id, {
        userId: user.id,
        officialEmail: "stu.authz@students.mirai.test",
        status: "active",
      });
      await tx.insert(schema.enrolment).values({
        studentId: stu.id,
        batchId: batch.id,
        startsOn: "2026-07-01",
        isActive: true,
        reason: "admission",
      });

      // Missing Phase 10 profile/leetcode -> profileComplete = false
      const v1 = await getViewer({ auth, headers, db: tx });
      expect(v1.authenticated).toBe(true);
      if (!v1.authenticated) throw new Error("expected authenticated");
      expect(v1.student?.id).toBe(stu.id);
      expect(v1.student?.campusId).toBe(campus.id);
      expect(v1.student?.batchId).toBe(batch.id);
      expect(v1.student?.profileComplete).toBe(false);

      // Add PROF-01 fields + active leetcode external account
      await tx.insert(schema.studentProfile).values({
        studentId: stu.id,
        githubUrl: "https://github.com/demo-stu",
        linkedinUrl: "https://www.linkedin.com/in/demo-stu",
        resumeUrl: "https://drive.example.com/resume.pdf",
      });
      await tx.insert(schema.externalAccount).values({
        studentId: stu.id,
        platform: "leetcode",
        handle: "demo_stu",
        handleNormalized: "demo_stu",
        profileUrl: "https://leetcode.com/u/demo_stu/",
        active: true,
      });

      // Every required link but onboarding not finished → still gated (Phase 10.3).
      const v2Pending = await getViewer({ auth, headers, db: tx });
      if (!v2Pending.authenticated) throw new Error("expected authenticated");
      expect(v2Pending.student?.profileComplete).toBe(false);

      // Onboarding finished (profile_completed_at) → profileComplete = true.
      await tx
        .update(schema.studentProfile)
        .set({ profileCompletedAt: new Date() })
        .where(eq(schema.studentProfile.studentId, stu.id));
      const v2 = await getViewer({ auth, headers, db: tx });
      if (!v2.authenticated) throw new Error("expected authenticated");
      expect(v2.student?.profileComplete).toBe(true);

      // DS-3 settings read from system_setting
      await setSetting(tx, "directory.crossCampus", false);
      const localDirScope = await scopeFor(v2, "directory", "read", { db: tx });
      expect(localDirScope.campusIds).toEqual([campus.id]);

      await setSetting(tx, "leaderboard.studentScope", "campus");
      const campusLbScope = await scopeFor(v2, "leaderboards", "read", { db: tx });
      expect(campusLbScope.campusIds).toEqual([campus.id]);
      expect(campusLbScope.batchIds).toBeUndefined();
    }));

  it("enforces Super Admin MFA lock and revokes expired admin sessions in DB", () =>
    withRollback(async (tx) => {
      const { auth, user, headers } = await signInHeaders(tx, "sa.authz@staff.mirai.test", {
        twoFactorEnabled: false,
      });
      await tx.insert(schema.roleAssignment).values({
        userId: user.id,
        role: "super_admin",
      });

      await expect(getViewer({ auth, headers, db: tx })).rejects.toBeInstanceOf(MfaRequiredError);

      // Enable TOTP and test 2h idle revocation
      await tx
        .update(schema.user)
        .set({ twoFactorEnabled: true })
        .where(eq(schema.user.id, user.id));
      const viewer = await getViewer({ auth, headers, db: tx });
      expect(viewer.authenticated).toBe(true);

      const threeHoursLater = new Date(Date.now() + 3 * 60 * 60 * 1000);
      const expired = await getViewer({ auth, headers, db: tx, now: threeHoursLater });
      expect(expired).toEqual(ANONYMOUS_VIEWER);

      const remaining = await tx
        .select({ id: schema.session.id })
        .from(schema.session)
        .where(eq(schema.session.userId, user.id));
      expect(remaining).toHaveLength(0);
    }));
});
