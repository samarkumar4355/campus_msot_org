import { randomBytes } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { makeCampus, makeStudent, makeUser, newId } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { scopeFor, type AuthenticatedViewer } from "../authz";
import { clearStudentRecomputes, queuedStudentRecomputes } from "../scoring/test-queue";
import {
  createGithubChallenge,
  consumeGithubChallenge,
  verifyGithubIdentity,
  unlinkGithubAction,
} from "./oauth";

const config = {
  clientId: "DEMO-client",
  clientSecret: "DEMO-secret",
  callbackUrl: "https://example.test/callback",
};
async function seed(db: Executor) {
  const campus = await makeCampus(db);
  const user = await makeUser(db, { status: "active", emailVerified: true });
  const student = await makeStudent(db, campus.id, { userId: user.id, status: "active" });
  const sessionId = newId();
  await db.insert(schema.session).values({
    id: sessionId,
    userId: user.id,
    token: randomBytes(32).toString("hex"),
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const viewer: AuthenticatedViewer = {
    authenticated: true,
    userId: user.id,
    email: user.email,
    name: user.name,
    emailVerified: true,
    twoFactorEnabled: false,
    session: {
      id: sessionId,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      reauthAt: new Date(),
    },
    grants: [],
    student: {
      id: student.id,
      campusId: campus.id,
      rollNo: student.rollNo,
      status: "active",
      batchId: null,
      sectionId: null,
      profileComplete: false,
    },
  };
  return { viewer, student, scope: await scopeFor(viewer, "profile", "write", { db }) };
}
describe("GitHub ownership storage and state", () => {
  it("requests zero scopes with PKCE and consumes session-bound state once", () =>
    withRollback(async (db) => {
      const { viewer } = await seed(db);
      const challenge = await createGithubChallenge(viewer, db, "/app/onboarding", config);
      const url = new URL(challenge.url);
      expect(url.searchParams.get("scope")).toBe("");
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      await expect(
        consumeGithubChallenge(viewer, db, challenge.state, "x".repeat(43)),
      ).rejects.toMatchObject({ code: "oauth_failed" });
      const consumed = await consumeGithubChallenge(viewer, db, challenge.state, challenge.state);
      expect(consumed.codeVerifier).not.toBe(challenge.state);
      await expect(
        consumeGithubChallenge(viewer, db, challenge.state, challenge.state),
      ).rejects.toMatchObject({ code: "oauth_failed" });
    }));
  it("rejects expired state and state from another session", () =>
    withRollback(async (db) => {
      const { viewer } = await seed(db);
      const challenge = await createGithubChallenge(viewer, db, "/app/me/profile", config);
      await expect(
        consumeGithubChallenge(
          { ...viewer, session: { ...viewer.session, id: newId() } },
          db,
          challenge.state,
          challenge.state,
        ),
      ).rejects.toMatchObject({ code: "oauth_failed" });
      await db.update(schema.githubOauthState).set({ expiresAt: new Date(0) });
      await expect(
        consumeGithubChallenge(viewer, db, challenge.state, challenge.state),
      ).rejects.toMatchObject({ code: "oauth_failed" });
    }));
  it("corrects a mismatched handle, records numeric identity, flags conflict, and unlinks with an audit", () =>
    withRollback(async (db) => {
      const first = await seed(db),
        second = await seed(db);
      await db.insert(schema.externalAccount).values({
        studentId: first.student.id,
        platform: "github",
        handle: "demo-entered",
        handleNormalized: "demo-entered",
        profileUrl: "https://github.com/demo-entered",
      });
      await clearStudentRecomputes(db, first.student.id);
      expect(
        await verifyGithubIdentity(first.scope, db, { id: "123", login: "DemoVerified" }),
      ).toMatchObject({ status: "mismatch", login: "DemoVerified" });
      expect(await queuedStudentRecomputes(db, first.student.id)).toBe(1);
      const [account] = await db
        .select()
        .from(schema.externalAccount)
        .where(
          and(
            eq(schema.externalAccount.studentId, first.student.id),
            eq(schema.externalAccount.active, true),
          ),
        );
      expect(account).toMatchObject({ platformUserId: "123", handle: "DemoVerified" });
      expect(account?.ownershipVerifiedAt).toBeInstanceOf(Date);
      expect(
        await verifyGithubIdentity(second.scope, db, { id: "123", login: "DemoVerified" }),
      ).toMatchObject({ status: "conflict" });
      expect(await db.select().from(schema.handleConflict)).toHaveLength(1);
      await clearStudentRecomputes(db, first.student.id);
      await unlinkGithubAction(
        {},
        {
          db,
          getViewer: () => Promise.resolve(first.viewer),
          withTransaction: (fn) => db.transaction(fn),
        },
      );
      expect(await queuedStudentRecomputes(db, first.student.id)).toBe(1);
      const [unlinked] = await db
        .select()
        .from(schema.externalAccount)
        .where(eq(schema.externalAccount.id, account!.id));
      expect(unlinked).toMatchObject({
        active: true,
        platformUserId: null,
        ownershipVerifiedAt: null,
      });
      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "external_account.unlink"));
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(account)).not.toMatch(/access.?token|refresh.?token/i);
    }));
});
