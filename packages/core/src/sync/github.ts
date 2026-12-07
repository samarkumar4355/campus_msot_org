import { setTimeout as delay } from "node:timers/promises";

import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";

import { getDb, JOB_RETRY_POLICY, schema, type Executor } from "@campus-msot/db";
import { parseRetryAfter } from "@campus-msot/integrations";
import {
  GithubAdapter,
  type GithubSyncData,
  type GithubSyncResult,
} from "@campus-msot/integrations/github";

import { transactionQueue, type JobDefinition } from "../jobs";
import { createLogger } from "../log";
import { recomputeOssMetrics } from "../oss/store";
import { enqueueStudentRecompute } from "../scoring/recompute";
import { getSetting } from "../settings";
import { ensureSyncState, recordCanaryOutcome } from "./persist";

const {
  externalAccount,
  student,
  platformSyncState,
  providerRequestClock,
  ghOwner,
  ghRepository,
  ghPullRequest,
  githubActivityCurrent,
} = schema;
const jobSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("student"), studentId: z.uuid() }),
  z.object({ kind: z.literal("sweep") }),
]);
export type GithubJobData = z.output<typeof jobSchema>;

export async function enqueueGithubSync(db: Executor, studentId: string): Promise<string | null> {
  const [account] = await db
    .select()
    .from(externalAccount)
    .where(
      and(
        eq(externalAccount.studentId, studentId),
        eq(externalAccount.platform, "github"),
        eq(externalAccount.active, true),
      ),
    )
    .limit(1);
  if (!account) return null;
  await ensureSyncState(db, account.id);
  return transactionQueue(db).send(
    "sync.github.student",
    { kind: "student", studentId },
    { ...JOB_RETRY_POLICY, singletonKey: `gh:${studentId}` },
  );
}
export function globallyLimitedGithubFetch(
  db: Executor,
  fetcher: typeof fetch = fetch,
): typeof fetch {
  return async (url, init) => {
    const outcome = await db.transaction(async (tx) => {
      const signal = init?.signal ?? undefined;
      for (;;) {
        signal?.throwIfAborted();
        const lock = await tx.execute<{ locked: boolean }>(
          sql`select pg_try_advisory_xact_lock(119845,115) as locked`,
        );
        if (lock.rows[0]?.locked) break;
        await delay(25, undefined, { signal });
      }
      const clock = await tx.execute<{ wait: number }>(
        sql`select greatest(0, 2200-extract(epoch from (clock_timestamp()-last_started_at))*1000)::integer as wait from provider_request_clock where provider='github'`,
      );
      if ((clock.rows[0]?.wait ?? 0) > 0) await delay(clock.rows[0]!.wait, undefined, { signal });
      let result: { readonly response: Response } | { readonly error: unknown };
      try {
        result = { response: await fetcher(url, init) };
      } catch (error) {
        result = { error };
      }
      const retryAfterMs =
        "response" in result &&
        ([403, 429].includes(result.response.status) || result.response.headers.has("retry-after"))
          ? (parseRetryAfter(result.response.headers.get("retry-after"), Date.now()) ?? 60_000)
          : 0;
      const reservedStart = sql`clock_timestamp() + ${Math.max(0, retryAfterMs - 2200)} * interval '1 millisecond'`;
      await tx
        .insert(providerRequestClock)
        .values({ provider: "github", lastStartedAt: reservedStart })
        .onConflictDoUpdate({
          target: providerRequestClock.provider,
          set: { lastStartedAt: reservedStart },
        });
      return result;
    });
    if ("error" in outcome) throw outcome.error;
    return outcome.response;
  };
}
export function runtimeGithubAdapter(db: Executor = getDb()): GithubAdapter {
  return new GithubAdapter({
    http: { fetch: globallyLimitedGithubFetch(db), logger: createLogger({ name: "github.http" }) },
  });
}
export async function persistGithubSync(
  db: Executor,
  accountId: string,
  result: GithubSyncResult,
  attemptedAt: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [identity] = await tx
      .select({ studentId: externalAccount.studentId })
      .from(externalAccount)
      .where(eq(externalAccount.id, accountId))
      .limit(1);
    if (!identity) return false;
    const [subject] = await tx
      .select({ id: student.id, status: student.status })
      .from(student)
      .where(eq(student.id, identity.studentId))
      .for("update")
      .limit(1);
    if (!subject || subject.status !== "active") return false;
    const [account] = await tx
      .select()
      .from(externalAccount)
      .where(eq(externalAccount.id, accountId))
      .for("update")
      .limit(1);
    if (!account?.active) return false;
    const [old] = await tx
      .select()
      .from(platformSyncState)
      .where(eq(platformSyncState.externalAccountId, accountId))
      .for("update")
      .limit(1);
    if (old?.lastAttemptAt && old.lastAttemptAt > attemptedAt) return false;
    if (!result.ok) {
      const error =
        result.error.code === "credentials_missing" || result.error.code === "oauth_failed"
          ? "upstream_error"
          : result.error.code;
      await tx
        .insert(platformSyncState)
        .values({
          externalAccountId: accountId,
          status: error === "not_found" ? "not_found" : "fetch_failed",
          lastAttemptAt: attemptedAt,
          consecutiveFailures: (old?.consecutiveFailures ?? 0) + 1,
          failureReason: error,
          nextDueAt: new Date(Date.now() + Math.max(300, result.error.retryAfter ?? 0) * 1000),
          adapterVersion: "1",
        })
        .onConflictDoUpdate({
          target: platformSyncState.externalAccountId,
          set: {
            status: error === "not_found" ? "not_found" : "fetch_failed",
            lastAttemptAt: attemptedAt,
            consecutiveFailures: (old?.consecutiveFailures ?? 0) + 1,
            failureReason: error,
            nextDueAt: new Date(Date.now() + Math.max(300, result.error.retryAfter ?? 0) * 1000),
          },
        });
      await enqueueStudentRecompute(account.studentId, tx);
      return true;
    }
    if (account.ownershipVerifiedAt && account.platformUserId !== result.data.githubUserId)
      throw new Error("github_identity_changed");
    if (account.ownershipVerifiedAt && account.handle !== result.data.login) {
      await tx
        .update(externalAccount)
        .set({
          handle: result.data.login,
          handleNormalized: result.data.login.toLowerCase(),
          profileUrl: `https://github.com/${result.data.login}`,
        })
        .where(eq(externalAccount.id, account.id));
      await tx
        .update(schema.studentProfile)
        .set({ githubUrl: `https://github.com/${result.data.login}` })
        .where(eq(schema.studentProfile.studentId, account.studentId));
    }
    await upsertGithubData(tx, account, result.data);
    const cadence = await getSetting(tx, "sync.cadenceHours");
    const state = {
      status: "ok" as const,
      lastAttemptAt: attemptedAt,
      lastSuccessAt: result.data.fetchedAt,
      consecutiveFailures: 0,
      failureReason: null,
      adapterVersion: "1",
      nextDueAt: new Date(result.data.fetchedAt.getTime() + cadence.github * 3_600_000),
    };
    await tx
      .insert(platformSyncState)
      .values({ externalAccountId: account.id, ...state })
      .onConflictDoUpdate({ target: platformSyncState.externalAccountId, set: state });
    await recomputeOssMetrics(tx, account.studentId, result.data.fetchedAt);
    return true;
  });
}
async function upsertGithubData(
  db: Executor,
  account: typeof externalAccount.$inferSelect,
  data: GithubSyncData,
): Promise<void> {
  for (const pr of data.prs) {
    const [owner] = await db
      .insert(ghOwner)
      .values(pr.repository.owner)
      .onConflictDoUpdate({
        target: ghOwner.githubId,
        set: {
          login: pr.repository.owner.login,
          htmlUrl: pr.repository.owner.htmlUrl,
          type: pr.repository.owner.type,
        },
      })
      .returning();
    if (!owner) throw new Error("GitHub owner persistence failed");
    const [repo] = await db
      .insert(ghRepository)
      .values({
        githubId: pr.repository.githubId,
        ownerId: owner.id,
        fullName: pr.repository.fullName,
        isFork: pr.repository.isFork,
        htmlUrl: pr.repository.htmlUrl,
      })
      .onConflictDoUpdate({
        target: ghRepository.githubId,
        set: {
          ownerId: owner.id,
          fullName: pr.repository.fullName,
          isFork: pr.repository.isFork,
          htmlUrl: pr.repository.htmlUrl,
        },
      })
      .returning();
    if (!repo) throw new Error("GitHub repository persistence failed");
    const values = {
      githubId: pr.githubId,
      nodeId: pr.nodeId,
      repositoryId: repo.id,
      externalAccountId: account.id,
      studentId: account.studentId,
      authorGithubId: pr.authorGithubId,
      authorLogin: pr.authorLogin,
      authorIsBot: pr.authorIsBot,
      number: pr.number,
      title: pr.title,
      htmlUrl: pr.htmlUrl,
      state: pr.state,
      mergedAt: pr.mergedAt,
      closedAt: pr.closedAt,
      ghCreatedAt: pr.createdAt,
      ghUpdatedAt: pr.updatedAt,
      isDraft: pr.isDraft,
      labels: pr.labels,
      lastSyncedAt: data.fetchedAt,
    };
    await db
      .insert(ghPullRequest)
      .values(values)
      .onConflictDoUpdate({ target: ghPullRequest.githubId, set: values });
  }
  const activity = {
    contributions365d: data.contributions365d,
    restrictedContributions365d: data.restrictedContributions365d,
    asOf: data.fetchedAt,
  };
  await db
    .insert(githubActivityCurrent)
    .values({ studentId: account.studentId, ...activity })
    .onConflictDoUpdate({ target: githubActivityCurrent.studentId, set: activity });
}
export function githubJobs(adapter: GithubAdapter = runtimeGithubAdapter()): {
  readonly sync: JobDefinition<GithubJobData>;
  readonly canary: JobDefinition<{ kind: "canary" }>;
  readonly reclassify: JobDefinition<{ kind: "reclassify" }>;
} {
  return {
    sync: {
      name: "sync.github.student",
      schema: jobSchema,
      singletonKey: (data) => (data.kind === "sweep" ? "gh:sweep" : `gh:${data.studentId}`),
      schedule: { cron: "*/15 * * * *", data: { kind: "sweep" } },
      handler: async (data, context) => {
        if (data.kind === "sweep") {
          const due = await context.db
            .select({ studentId: externalAccount.studentId })
            .from(externalAccount)
            .innerJoin(
              student,
              and(eq(student.id, externalAccount.studentId), eq(student.status, "active")),
            )
            .leftJoin(
              platformSyncState,
              eq(platformSyncState.externalAccountId, externalAccount.id),
            )
            .where(
              and(
                eq(externalAccount.platform, "github"),
                eq(externalAccount.active, true),
                or(
                  isNull(platformSyncState.nextDueAt),
                  lte(platformSyncState.nextDueAt, new Date()),
                ),
              ),
            );
          for (const [index, row] of due.entries())
            await transactionQueue(context.db).send(
              "sync.github.student",
              { kind: "student", studentId: row.studentId },
              {
                ...JOB_RETRY_POLICY,
                singletonKey: `gh:${row.studentId}`,
                startAfter: new Date(Date.now() + index * 2200),
              },
            );
          return { queued: due.length };
        }
        const [account] = await context.db
          .select()
          .from(externalAccount)
          .where(
            and(
              eq(externalAccount.studentId, data.studentId),
              eq(externalAccount.platform, "github"),
              eq(externalAccount.active, true),
            ),
          )
          .limit(1);
        if (!account) return { skipped: true };
        const [state] = await context.db
          .select()
          .from(platformSyncState)
          .where(eq(platformSyncState.externalAccountId, account.id))
          .limit(1);
        if (
          state?.status === "fetch_failed" &&
          state.failureReason === "rate_limited" &&
          state.nextDueAt &&
          state.nextDueAt > new Date()
        )
          return { deferred: true };
        const attemptedAt = new Date();
        const result = await adapter.sync(account.handle, {
          since: state?.lastSuccessAt ?? undefined,
          githubUserId: account.ownershipVerifiedAt
            ? (account.platformUserId ?? undefined)
            : undefined,
          signal: context.signal,
        });
        await persistGithubSync(context.db, account.id, result, attemptedAt);
        if (!result.ok) throw new Error("github_sync_failed");
        return {
          prs: result.data.prs.length,
          incremental: state?.lastSuccessAt !== null && state?.lastSuccessAt !== undefined,
          contributions365d: result.data.contributions365d,
        };
      },
      onFinalFailure: async (data, context) => {
        if (data.kind !== "student") return;
        const [account] = await context.db
          .select()
          .from(externalAccount)
          .where(
            and(
              eq(externalAccount.studentId, data.studentId),
              eq(externalAccount.platform, "github"),
              eq(externalAccount.active, true),
            ),
          )
          .limit(1);
        if (account)
          await context.db
            .update(platformSyncState)
            .set({ status: "fetch_failed", failureReason: "upstream_error" })
            .where(
              and(
                eq(platformSyncState.externalAccountId, account.id),
                isNull(platformSyncState.lastAttemptAt),
              ),
            );
      },
    },
    canary: {
      name: "canary.github",
      schema: z.object({ kind: z.literal("canary") }),
      singletonKey: () => "canary:github",
      schedule: { cron: "45 6 * * *", data: { kind: "canary" } },
      handler: async (_data, context) => {
        const result = await adapter.sync("octocat", { signal: context.signal });
        const reason =
          !result.ok &&
          ["not_found", "rate_limited", "upstream_error", "blocked", "schema_changed"].includes(
            result.error.code,
          )
            ? (result.error.code as
                "not_found" | "rate_limited" | "upstream_error" | "blocked" | "schema_changed")
            : "exception";
        await recordCanaryOutcome(
          context.db,
          "github",
          result.ok
            ? { ok: true, checkedAt: new Date() }
            : { ok: false, checkedAt: new Date(), reason },
        );
        return { healthy: result.ok };
      },
    },
    reclassify: {
      name: "oss.reclassify",
      schema: z.object({ kind: z.literal("reclassify") }),
      singletonKey: () => "oss:reclassify",
      handler: async (_data, context) => {
        const accounts = await context.db
          .select({ studentId: externalAccount.studentId })
          .from(externalAccount)
          .where(and(eq(externalAccount.platform, "github"), eq(externalAccount.active, true)));
        for (const account of accounts)
          await context.db.transaction((tx) => recomputeOssMetrics(tx, account.studentId));
        return { students: accounts.length };
      },
    },
  };
}
