import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { withRollback } from "@campus-msot/db/test-harness";
import {
  exchangeGithubCode,
  type GithubPr,
  type GithubSyncResult,
} from "@campus-msot/integrations/github";

import { scopeFor, type AuthenticatedViewer } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { createGithubChallenge, finishGithubOauth, unlinkGithubAction } from "../github/oauth";
import { createLogger } from "../log";
import { clearStudentRecomputes, queuedStudentRecomputes } from "../scoring/test-queue";
import { persistGithubSync, githubJobs } from "../sync/github";
import { activateOssPolicyAction, disqualifyPrAction } from "./actions";
import { getOssDetail, listOssLeaderboard, listOssPrs } from "./index";
import { DEFAULT_OSS_POLICY } from "./policy";

const logger = createLogger({ name: "oss-test", level: "silent" });
const config = {
  clientId: "DEMO-client",
  clientSecret: "DEMO-secret",
  callbackUrl: "https://example.test/callback",
};
const makePr = (id: string, state: "open" | "closed", merged: boolean): GithubPr => ({
  githubId: id,
  nodeId: `PR_DEMO_${id}`,
  number: Number(id),
  title: "DEMO public contribution",
  htmlUrl: `https://github.com/demo-external/repo/pull/${id}`,
  state,
  mergedAt: merged ? new Date("2026-08-02") : null,
  closedAt: state === "closed" ? new Date("2026-08-02") : null,
  createdAt: new Date("2026-08-01"),
  updatedAt: new Date("2026-08-02"),
  isDraft: false,
  authorGithubId: "10",
  authorLogin: "demo-verified",
  authorIsBot: false,
  labels: [],
  repository: {
    githubId: "30",
    fullName: "demo-external/repo",
    isFork: false,
    htmlUrl: "https://github.com/demo-external/repo",
    owner: {
      githubId: "20",
      login: "demo-external",
      type: "Organization",
      htmlUrl: "https://github.com/demo-external",
    },
  },
});
async function verified(db: Executor) {
  const world = await seedAuthzFixtures(db);
  const viewer = world.fixtures.stuG1.viewer as AuthenticatedViewer;
  const challenge = await createGithubChallenge(viewer, db, "/app/me/profile", config);
  const outcome = await finishGithubOauth(viewer, challenge.state, challenge.state, "DEMO-code", {
    db,
    config,
    exchange: (config, code, verifier) =>
      exchangeGithubCode(config, code, verifier, {
        fetch: (input) =>
          Promise.resolve(
            new Response(
              JSON.stringify(
                (typeof input === "string"
                  ? input
                  : input instanceof URL
                    ? input.href
                    : input.url
                ).includes("access_token")
                  ? { access_token: "DEMO-ephemeral-token", scope: "", token_type: "bearer" }
                  : { id: 10, login: "demo-verified" },
              ),
            ),
          ),
      }),
  });
  expect(outcome.outcome.status).toBe("verified");
  const [account] = await db
    .select()
    .from(schema.externalAccount)
    .where(
      and(
        eq(schema.externalAccount.studentId, viewer.student!.id),
        eq(schema.externalAccount.platform, "github"),
        eq(schema.externalAccount.active, true),
      ),
    );
  return { world, viewer, account: account! };
}
const success = (prs: readonly GithubPr[], at = new Date()): GithubSyncResult => ({
  ok: true,
  data: {
    githubUserId: "10",
    login: "demo-verified",
    prs,
    contributions365d: 42,
    restrictedContributions365d: 7,
    fetchedAt: at,
  },
});
describe("Phase 12 persistence, reclassification and permission boundaries", () => {
  it("traces mocked OAuth → sync → summary/leaderboard/detail → admin reason → HQ policy → reclassification", () =>
    withRollback(async (db) => {
      const { world, viewer, account } = await verified(db);
      const id = viewer.student!.id;
      const result = success([
        makePr("1", "closed", true),
        makePr("2", "open", false),
        makePr("3", "closed", false),
      ]);
      await clearStudentRecomputes(db, id);
      await persistGithubSync(db, account.id, result, new Date());
      expect(await queuedStudentRecomputes(db, id)).toBe(1);
      await persistGithubSync(db, account.id, result, new Date());
      const own = await scopeFor(viewer, "profile", "read", { db });
      let detail = await getOssDetail(own, id, db);
      expect(detail.prs).toHaveLength(3);
      expect(detail.metrics).toMatchObject({
        totalQualifying: 3,
        open: 1,
        merged: 1,
        closedUnmerged: 1,
        reposCount: 1,
        orgsCount: 1,
        mergedExternalVerified: 1,
      });
      expect(detail.activity).toMatchObject({
        contributions365d: 42,
        restrictedContributions365d: 7,
      });
      const cohort = await scopeFor(viewer, "open_source", "read", { db });
      expect((await listOssLeaderboard(cohort, {}, db)).find((r) => r.own)).toMatchObject({
        rank: 1,
        merged: 1,
      });
      const merged = detail.prs.find((r) => r.pr.githubId === "1")!;
      const admin = world.fixtures.caG.viewer;
      await disqualifyPrAction(
        { prId: merged.pr.id, reason: "DEMO trivial contribution" },
        {
          db,
          getViewer: () => Promise.resolve(admin),
          withTransaction: (fn) => db.transaction(fn),
        },
      );
      detail = await getOssDetail(own, id, db);
      expect(detail.prs.find((r) => r.pr.githubId === "1")?.pr.adminReason).toBe(
        "DEMO trivial contribution",
      );
      expect(detail.metrics?.mergedExternalVerified).toBe(0);
      // Incremental upsert must preserve the admin override.
      await persistGithubSync(db, account.id, result, new Date());
      expect(
        (await getOssDetail(own, id, db)).prs.find((r) => r.pr.githubId === "1")?.pr
          .disqualifyReason,
      ).toBe("admin_disqualified");
      await activateOssPolicyAction(
        { ...DEFAULT_OSS_POLICY, internalOwnerDenylist: ["DEMO-EXTERNAL"] },
        {
          db,
          getViewer: () => Promise.resolve(world.fixtures.sa.viewer),
          withTransaction: (fn) => db.transaction(fn),
        },
      );
      await clearStudentRecomputes(db, id);
      await githubJobs().reclassify.handler(
        { kind: "reclassify" },
        { db, logger, jobId: "DEMO-reclassify", attempt: 1 },
      );
      expect(await queuedStudentRecomputes(db, id)).toBe(1);
      expect((await getOssDetail(own, id, db)).metrics?.totalQualifying).toBe(0);
      const audits = await db.select({ action: schema.auditLog.action }).from(schema.auditLog);
      expect(audits.map((r) => r.action)).toEqual(
        expect.arrayContaining(["external_account.verify", "pr.disqualify", "oss.policy_activate"]),
      );
      const tokens = await db.select().from(schema.account);
      expect(
        tokens.every(
          (row) => row.accessToken === null && row.refreshToken === null && row.idToken === null,
        ),
      ).toBe(true);
    }));
  it("does not convert unsynced NULL to zero, and unlink removes readiness eligibility", () =>
    withRollback(async (db) => {
      const { viewer, account } = await verified(db);
      const own = await scopeFor(viewer, "profile", "read", { db });
      expect((await getOssDetail(own, account.studentId, db)).metrics).toBeNull();
      await persistGithubSync(db, account.id, success([makePr("1", "closed", true)]), new Date());
      await unlinkGithubAction(
        {},
        {
          db,
          getViewer: () => Promise.resolve(viewer),
          withTransaction: (fn) => db.transaction(fn),
        },
      );
      expect((await getOssDetail(own, account.studentId, db)).metrics?.mergedExternalVerified).toBe(
        0,
      );
    }));
  it("keeps last good data on failure and refuses stale/inactive-account completions", () =>
    withRollback(async (db) => {
      const { viewer, account } = await verified(db);
      const own = await scopeFor(viewer, "profile", "read", { db });
      const at = new Date();
      await persistGithubSync(db, account.id, success([makePr("1", "closed", true)], at), at);
      const { GithubError } = await import("@campus-msot/integrations/github");
      await persistGithubSync(
        db,
        account.id,
        { ok: false, error: new GithubError("rate_limited", 60) },
        new Date(at.getTime() + 1000),
      );
      expect((await getOssDetail(own, account.studentId, db)).metrics?.merged).toBe(1);
      expect((await getOssDetail(own, account.studentId, db)).sync?.status).toBe("fetch_failed");
      expect(await persistGithubSync(db, account.id, success([]), at)).toBe(false);
      await db
        .update(schema.externalAccount)
        .set({ active: false })
        .where(eq(schema.externalAccount.id, account.id));
      expect(await persistGithubSync(db, account.id, success([]), new Date())).toBe(false);
    }));
  it("opens the leaderboard to all, but denies other students' full detail, student disqualification/PR export and cross-campus overrides", () =>
    withRollback(async (db) => {
      const { world, viewer, account } = await verified(db);
      await persistGithubSync(db, account.id, success([makePr("1", "closed", true)]), new Date());
      const cohort = await scopeFor(viewer, "open_source", "read", { db });
      // The OSS leaderboard is open to every student across campuses and batches.
      await expect(
        listOssLeaderboard(cohort, { batchId: world.batches.G2.id }, db),
      ).resolves.toBeDefined();
      await expect(getOssDetail(cohort, world.fixtures.stuG2.studentId!, db)).rejects.toMatchObject(
        { name: "NotFoundError" },
      );
      await expect(listOssPrs(cohort, {}, db)).rejects.toMatchObject({ name: "ForbiddenError" });
      const [pr] = await db
        .select()
        .from(schema.ghPullRequest)
        .where(eq(schema.ghPullRequest.studentId, account.studentId));
      for (const [actor, name] of [
        [viewer, "ForbiddenError"],
        [world.fixtures.caJ.viewer, "NotFoundError"],
      ] as const)
        await expect(
          disqualifyPrAction(
            { prId: pr!.id, reason: "DEMO reason" },
            {
              db,
              getViewer: () => Promise.resolve(actor),
              withTransaction: (fn) => db.transaction(fn),
            },
          ),
        ).rejects.toMatchObject({ name });
    }));
});
