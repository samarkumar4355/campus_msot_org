import { and, eq } from "drizzle-orm";

import { schema } from "@campus-msot/core/authz/testing";
import {
  createGithubStartAction,
  verifyGithubAction,
  unlinkGithubAction,
} from "@campus-msot/core/github";
import {
  activateOssPolicyAction,
  disqualifyPrAction,
  resyncGithubAction,
  DEFAULT_OSS_POLICY,
} from "@campus-msot/core/oss";

import { probeDeps, type Probe } from "./hq-probes";

const startGithubAction = createGithubStartAction(() => ({
  clientId: "DEMO-client",
  clientSecret: "DEMO-secret",
  callbackUrl: "https://example.test/callback",
}));
let sequence = 0;
export const GITHUB_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "github.verify_start": (ctx) =>
    startGithubAction({ returnPath: "/app/me/profile" }, probeDeps(ctx)),
  "external_account.verify": (ctx) =>
    verifyGithubAction(
      { id: String(1000000 + ++sequence), login: `demo-matrix-gh-${sequence}` },
      probeDeps(ctx),
    ),
  "external_account.unlink": (ctx) => unlinkGithubAction({}, probeDeps(ctx)),
  "github.resync": async (ctx) => {
    if (ctx.viewer.student)
      await ctx.tx
        .insert(schema.externalAccount)
        .values({
          studentId: ctx.viewer.student.id,
          platform: "github",
          handle: `demo-matrix-gh-${++sequence}`,
          handleNormalized: `demo-matrix-gh-${sequence}`,
          profileUrl: `https://github.com/demo-matrix-gh-${sequence}`,
        })
        .onConflictDoNothing();
    return resyncGithubAction({}, probeDeps(ctx));
  },
  "oss.policy_activate": (ctx) => activateOssPolicyAction(DEFAULT_OSS_POLICY, probeDeps(ctx)),
  "pr.disqualify": async (ctx) => {
    const campus = ctx.viewer.grants.find((g) => g.role === "campus_admin")?.campusId;
    const id =
      campus === ctx.fixtures.campuses.J.id
        ? ctx.fixtures.fixtures.stuJ1.studentId!
        : ctx.fixtures.fixtures.stuG2.studentId!;
    const n = ++sequence;
    await ctx.tx
      .insert(schema.externalAccount)
      .values({
        studentId: id,
        platform: "github",
        handle: `demo-pr-${n}`,
        handleNormalized: `demo-pr-${n}`,
        profileUrl: `https://github.com/demo-pr-${n}`,
      })
      .onConflictDoNothing();
    const [account] = await ctx.tx
      .select()
      .from(schema.externalAccount)
      .where(
        and(
          eq(schema.externalAccount.studentId, id),
          eq(schema.externalAccount.platform, "github"),
          eq(schema.externalAccount.active, true),
        ),
      )
      .limit(1);
    const [owner] = await ctx.tx
      .insert(schema.ghOwner)
      .values({
        githubId: String(n),
        login: `demo-org-${n}`,
        type: "Organization",
        htmlUrl: `https://github.com/demo-org-${n}`,
      })
      .returning();
    const [repo] = await ctx.tx
      .insert(schema.ghRepository)
      .values({
        githubId: String(n),
        ownerId: owner!.id,
        fullName: `demo-org-${n}/demo`,
        isFork: false,
        htmlUrl: `https://github.com/demo-org-${n}/demo`,
      })
      .returning();
    const [pr] = await ctx.tx
      .insert(schema.ghPullRequest)
      .values({
        githubId: String(n),
        nodeId: `PR_DEMO_${n}`,
        repositoryId: repo!.id,
        studentId: id,
        externalAccountId: account!.id,
        authorGithubId: String(n),
        authorLogin: "demo-student",
        number: 1,
        title: "DEMO PR",
        htmlUrl: `https://github.com/demo-org-${n}/demo/pull/1`,
        state: "open",
        ghCreatedAt: new Date(),
        ghUpdatedAt: new Date(),
        isDraft: false,
        lastSyncedAt: new Date(),
      })
      .returning();
    return disqualifyPrAction(
      { prId: pr!.id, reason: "DEMO invalid contribution" },
      probeDeps(ctx),
    );
  },
};
