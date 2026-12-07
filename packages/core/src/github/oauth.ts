import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { and, eq, gt, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";

import { getDb, schema, type Executor } from "@campus-msot/db";
import {
  exchangeGithubCode,
  GithubError,
  githubIdentitySchema,
  type GithubIdentity,
  type GithubOauthConfig,
} from "@campus-msot/integrations/github";

import {
  action,
  can,
  ForbiddenError,
  scopeFor,
  UnauthenticatedError,
  type AuthenticatedViewer,
  type Scope,
  type Viewer,
} from "../authz";
import { setOwnHandle } from "../dal/external-accounts";
import { assertValidScope } from "../dal/index";
import { recomputeOssMetrics } from "../oss/store";
import { consume, hashRateLimitKey } from "../ratelimit";
import { enqueueStudentRecompute } from "../scoring/recompute";
import { enqueueGithubSync } from "../sync/github";

const { githubOauthState: states, student, externalAccount, handleConflict } = schema;
export const GITHUB_STATE_COOKIE = "msot.github_state";
export const GITHUB_RETURN_PATHS = ["/app/onboarding", "/app/me/profile"] as const;
export type GithubReturnPath = (typeof GITHUB_RETURN_PATHS)[number];
const hash = (value: string): string => createHash("sha256").update(value).digest("hex");
export function githubOauthConfig(): GithubOauthConfig {
  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new GithubError("credentials_missing");
  return {
    clientId,
    clientSecret,
    callbackUrl: new URL(
      "/api/v1/integrations/github/callback",
      process.env.APP_BASE_URL ?? "http://localhost:3000",
    ).href,
  };
}
async function ownPolicy(
  viewer: Viewer,
  db: Executor,
): Promise<{ readonly viewer: AuthenticatedViewer; readonly scope: Scope }> {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const decision = can(viewer, "handles:update_own");
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  return { viewer, scope: await scopeFor(viewer, "profile", "write", { db }) };
}
export async function createGithubChallenge(
  viewer: Viewer,
  db: Executor,
  returnPath: GithubReturnPath,
  config: GithubOauthConfig = githubOauthConfig(),
) {
  const policy = await ownPolicy(viewer, db);
  const budget = await consume(hashRateLimitKey("github-verify", policy.viewer.userId), 10, 3600, {
    db,
  });
  if (!budget.allowed) throw new GithubError("rate_limited", budget.retryAfterSec);
  const state = randomBytes(32).toString("base64url"),
    verifier = randomBytes(32).toString("base64url");
  await db
    .delete(states)
    .where(or(lt(states.expiresAt, new Date()), eq(states.sessionId, policy.viewer.session.id)));
  await db.insert(states).values({
    stateHash: hash(state),
    codeVerifier: verifier,
    userId: policy.viewer.userId,
    sessionId: policy.viewer.session.id,
    studentId: policy.scope.ownStudentId!,
    returnPath,
    expiresAt: new Date(Date.now() + 600_000),
  });
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.callbackUrl,
    state,
    scope: "",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    allow_signup: "false",
  }).toString();
  return { state, url: url.href };
}
export async function consumeGithubChallenge(
  viewer: Viewer,
  db: Executor,
  state: string,
  cookie: string,
) {
  const policy = await ownPolicy(viewer, db);
  if (
    !/^[\w-]{43}$/.test(state) ||
    !/^[\w-]{43}$/.test(cookie) ||
    !timingSafeEqual(Buffer.from(state), Buffer.from(cookie))
  )
    throw new GithubError("oauth_failed");
  const [challenge] = await db
    .delete(states)
    .where(
      and(
        eq(states.stateHash, hash(state)),
        eq(states.userId, policy.viewer.userId),
        eq(states.sessionId, policy.viewer.session.id),
        eq(states.studentId, policy.scope.ownStudentId!),
        gt(states.expiresAt, new Date()),
      ),
    )
    .returning();
  if (!challenge || !(GITHUB_RETURN_PATHS as readonly string[]).includes(challenge.returnPath))
    throw new GithubError("oauth_failed");
  return challenge;
}
export interface GithubVerificationOutcome {
  readonly studentId: string;
  readonly campusId: string;
  readonly status: "verified" | "mismatch" | "conflict" | "unlinked";
  readonly login: string | null;
}
export async function verifyGithubIdentity(
  scope: Scope,
  db: Executor,
  identity: GithubIdentity,
): Promise<GithubVerificationOutcome> {
  assertValidScope(scope);
  if (!scope.ownStudentId || scope.audience !== "self") throw new ForbiddenError();
  githubIdentitySchema.parse(identity);
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`github:${identity.id}`},0))`,
  );
  const [subject] = await db
    .select()
    .from(student)
    .where(eq(student.id, scope.ownStudentId))
    .for("update")
    .limit(1);
  if (!subject || subject.status !== "active") throw new ForbiddenError();
  const [holder] = await db
    .select({ account: externalAccount, student })
    .from(externalAccount)
    .innerJoin(student, eq(student.id, externalAccount.studentId))
    .where(
      and(
        eq(externalAccount.platform, "github"),
        eq(externalAccount.active, true),
        ne(externalAccount.studentId, subject.id),
        or(
          eq(externalAccount.platformUserId, identity.id),
          eq(externalAccount.handleNormalized, identity.login.toLowerCase()),
        ),
      ),
    )
    .limit(1);
  if (holder) {
    await db
      .insert(handleConflict)
      .values({
        claimantStudentId: subject.id,
        claimantCampusId: subject.campusId,
        holderStudentId: holder.student.id,
        holderCampusId: holder.student.campusId,
        platform: "github",
        handleNormalized: identity.login.toLowerCase(),
        attemptedHandle: identity.login,
      })
      .onConflictDoNothing();
    return { studentId: subject.id, campusId: subject.campusId, status: "conflict", login: null };
  }
  const [before] = await db
    .select()
    .from(externalAccount)
    .where(
      and(
        eq(externalAccount.studentId, subject.id),
        eq(externalAccount.platform, "github"),
        eq(externalAccount.active, true),
      ),
    )
    .limit(1);
  const linked = await setOwnHandle(scope, db, { platform: "github", input: identity.login });
  if (linked.status === "conflict")
    return { studentId: subject.id, campusId: subject.campusId, status: "conflict", login: null };
  await db
    .update(externalAccount)
    .set({ platformUserId: identity.id, ownershipVerifiedAt: new Date() })
    .where(
      and(
        eq(externalAccount.studentId, subject.id),
        eq(externalAccount.platform, "github"),
        eq(externalAccount.active, true),
      ),
    );
  await recomputeOssMetrics(db, subject.id);
  await enqueueStudentRecompute(subject.id, db);
  await enqueueGithubSync(db, subject.id);
  return {
    studentId: subject.id,
    campusId: subject.campusId,
    status: before && before.handle !== identity.login ? "mismatch" : "verified",
    login: identity.login,
  };
}
export const verifyGithubAction = action<
  typeof githubIdentitySchema,
  Awaited<ReturnType<typeof ownPolicy>>,
  GithubVerificationOutcome
>(
  {
    key: "external_account.verify",
    module: "profile",
    policy: async (viewer, _input, ctx) => ownPolicy(viewer, ctx.db),
    audit: {
      action: "external_account.verify",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
      meta: ({ result }) => ({ status: result.status, login: result.login }),
    },
  },
  githubIdentitySchema,
  ({ input, tx, policy }) => verifyGithubIdentity(policy.scope, tx, input),
);

export const unlinkGithubAction = action<
  z.ZodObject<Record<string, never>>,
  Awaited<ReturnType<typeof ownPolicy>>,
  GithubVerificationOutcome
>(
  {
    key: "external_account.unlink",
    module: "profile",
    policy: async (viewer, _input, ctx) => ownPolicy(viewer, ctx.db),
    audit: {
      action: "external_account.unlink",
      entityType: "student",
      entityId: ({ result }) => result.studentId,
      campusId: ({ result }) => result.campusId,
    },
  },
  z.object({}),
  async ({ tx, policy }): Promise<GithubVerificationOutcome> => {
    const [subject] = await tx
      .select()
      .from(student)
      .where(eq(student.id, policy.scope.ownStudentId!))
      .for("update")
      .limit(1);
    if (!subject) throw new ForbiddenError();
    await tx
      .update(externalAccount)
      .set({ platformUserId: null, ownershipVerifiedAt: null })
      .where(
        and(
          eq(externalAccount.studentId, subject.id),
          eq(externalAccount.platform, "github"),
          eq(externalAccount.active, true),
        ),
      );
    await recomputeOssMetrics(tx, subject.id);
    await enqueueStudentRecompute(subject.id, tx);
    return { studentId: subject.id, campusId: subject.campusId, status: "unlinked", login: null };
  },
);

export async function finishGithubOauth(
  viewer: Viewer,
  state: string,
  cookie: string,
  code: string,
  options: {
    readonly db?: Executor;
    readonly exchange?: typeof exchangeGithubCode;
    readonly config?: GithubOauthConfig;
  } = {},
) {
  const db = options.db ?? getDb();
  const challenge = await db.transaction((tx) => consumeGithubChallenge(viewer, tx, state, cookie));
  const identity = await (options.exchange ?? exchangeGithubCode)(
    options.config ?? githubOauthConfig(),
    code,
    challenge.codeVerifier,
  );
  const outcome = await verifyGithubAction(identity, {
    getViewer: () => Promise.resolve(viewer),
    withTransaction: (fn) => db.transaction(fn),
    db,
  });
  return { returnPath: challenge.returnPath, outcome };
}

const startSchema = z.object({ returnPath: z.enum(GITHUB_RETURN_PATHS) });
export function createGithubStartAction(config: () => GithubOauthConfig = githubOauthConfig) {
  return action<
    typeof startSchema,
    Awaited<ReturnType<typeof ownPolicy>>,
    { state: string; url: string }
  >(
    {
      key: "github.verify_start",
      module: "profile",
      policy: async (viewer, _input, ctx) => ownPolicy(viewer, ctx.db),
      audit: {
        action: "external_account.verify_start",
        entityType: "student",
        entityId: ({ policy }) => policy.scope.ownStudentId,
      },
    },
    startSchema,
    ({ input, policy, tx }) => createGithubChallenge(policy.viewer, tx, input.returnPath, config()),
  );
}
export const startGithubAction = createGithubStartAction();
