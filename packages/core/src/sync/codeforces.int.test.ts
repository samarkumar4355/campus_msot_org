import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { createDb, createPool, schema, type Executor } from "@campus-msot/db";
import { makeCampus, makeExternalAccount, makeStudent } from "@campus-msot/db/test-fixtures";
import { testDatabaseUrls, testDb, withRollback } from "@campus-msot/db/test-harness";
import { CodeforcesAdapter } from "@campus-msot/integrations/codeforces";

import { transactionQueue } from "../jobs";
import { createLogger } from "../log";
import { codeforcesJobs, enqueueCodeforcesSync, reconcileCodeforcesFailures } from "./codeforces";
import { globallyLimitedFetch } from "./codeforces-client";
import { canaryJob } from "./jobs";

const logger = createLogger({ name: "codeforces-test", level: "silent" });
function adapterFor(handler: typeof fetch) {
  let now = 0;
  return new CodeforcesAdapter({
    pageSize: 2,
    http: {
      fetch: handler,
      maxRetries: 0,
      now: () => now,
      sleep: (ms) => {
        now += ms;
        return Promise.resolve();
      },
    },
  });
}
const response = (result: unknown): Promise<Response> =>
  Promise.resolve(new Response(JSON.stringify({ status: "OK", result })));
async function seed(tx: Executor) {
  const campus = await makeCampus(tx);
  const student = await makeStudent(tx, campus.id, { status: "active" });
  const account = await makeExternalAccount(tx, student.id, { handle: "demo_cf_job" });
  return { student, account };
}

describe("Codeforces worker integration", () => {
  it("refetches user.info on retries instead of publishing a cached batch rating as fresh", () =>
    withRollback(async (tx) => {
      const { student, account } = await seed(tx);
      const calls: string[] = [];
      const adapter = adapterFor(async (input) => {
        const path = inputUrl(input).pathname;
        calls.push(path);
        return path.endsWith("user.info")
          ? response([{ handle: account.handle, rating: 1900 }])
          : response([]);
      });
      await codeforcesJobs(adapter).detail.handler(
        { externalAccountId: account.id, user: { handle: account.handle, rating: 1200 } },
        { db: tx, logger, jobId: "manual-retry", attempt: 2 },
      );
      const [metrics] = await tx
        .select()
        .from(schema.codingMetricsCurrent)
        .where(eq(schema.codingMetricsCurrent.studentId, student.id));
      expect(calls).toContain("/api/user.info");
      expect(metrics?.rating).toBe(1900);
    }));
  it("reconciles terminal queue failures that never reached the adapter handler", () =>
    withRollback(async (tx) => {
      const { account } = await seed(tx);
      const id = await transactionQueue(tx).send(
        "sync.codeforces.detail",
        { externalAccountId: account.id },
        { retryLimit: 0 },
      );
      if (!id) throw new Error("Missing queued job");
      await transactionQueue(tx).fail("sync.codeforces.detail", id, { message: "job_failed" });
      expect(await reconcileCodeforcesFailures(tx)).toBe(1);
      const [state] = await tx
        .select()
        .from(schema.platformSyncState)
        .where(eq(schema.platformSyncState.externalAccountId, account.id));
      expect(state).toMatchObject({ status: "fetch_failed", failureReason: "upstream_error" });
      expect(await reconcileCodeforcesFailures(tx)).toBe(0);
    }));
  it("shares its global request clock across independent database clients and never starts an aborted request", async () => {
    const otherPool = createPool(testDatabaseUrls().runtime, {
      max: 2,
      applicationName: "codeforces-limit-test",
    });
    try {
      const starts: number[] = [];
      const fetcher: typeof fetch = async () => {
        starts.push(performance.now());
        return response([]);
      };
      const first = globallyLimitedFetch(testDb(), fetcher);
      const second = globallyLimitedFetch(createDb(otherPool), fetcher);
      await Promise.all([
        first("https://codeforces.com/api/user.info"),
        second("https://codeforces.com/api/user.rating"),
        first("https://codeforces.com/api/user.status"),
      ]);
      expect(starts).toHaveLength(3);
      expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(2000);
      expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(2000);
      await expect(
        second("https://codeforces.com/api/user.info", { signal: AbortSignal.timeout(10) }),
      ).rejects.toBeDefined();
      expect(starts).toHaveLength(3);
    } finally {
      await otherPool.end();
    }
  });
  it("runs batch info, singleton detail enqueue, incremental detail persistence, and daily canary", () =>
    withRollback(async (tx) => {
      const { student, account } = await seed(tx);
      const offsets: string[] = [];
      let incremental = false;
      const adapter = adapterFor(async (input) => {
        const url = inputUrl(input);
        if (url.pathname.endsWith("user.info"))
          return response([
            {
              handle: account.handle,
              rating: 1400,
              maxRating: 1500,
              rank: "specialist",
              maxRank: "expert",
            },
          ]);
        if (url.pathname.endsWith("user.rating"))
          return response([
            { contestId: 1, ratingUpdateTimeSeconds: 100, oldRating: 1412, newRating: 1400 },
          ]);
        const from = url.searchParams.get("from")!;
        offsets.push(from);
        return response(
          from !== "1"
            ? []
            : incremental
              ? [
                  { id: 5, verdict: "OK", problem: { contestId: 2, index: "A" } },
                  { id: 4, verdict: "OK", problem: { contestId: 1, index: "A" } },
                ]
              : [
                  { id: 4, verdict: "OK", problem: { contestId: 1, index: "A" } },
                  { id: 3, verdict: "OK", problem: { contestId: 1, index: "A" } },
                ],
        );
      });
      const jobs = codeforcesJobs(adapter);
      const context = {
        db: tx as ReturnType<typeof testDb>,
        logger,
        jobId: "test-codeforces",
        attempt: 1,
      };
      expect(jobs.batch.schedule?.cron).toBe("0 */12 * * *");
      await jobs.batch.handler({ kind: "batch" }, context);
      expect(await enqueueCodeforcesSync(tx, account.id)).toBeNull();
      const queued = await tx.execute<{ count: number }>(
        sql`select count(*)::integer as count from pgboss.job where name = 'sync.codeforces.detail' and data->>'externalAccountId' = ${account.id}`,
      );
      expect(queued.rows[0]?.count).toBe(1);
      await jobs.detail.handler({ externalAccountId: account.id }, context);
      incremental = true;
      await jobs.detail.handler({ externalAccountId: account.id }, context);
      expect(offsets).toEqual(["1", "3", "1"]);
      const [metrics] = await tx
        .select()
        .from(schema.codingMetricsCurrent)
        .where(
          and(
            eq(schema.codingMetricsCurrent.studentId, student.id),
            eq(schema.codingMetricsCurrent.platform, "codeforces"),
          ),
        );
      expect(metrics).toMatchObject({
        solvedTotal: 2,
        rating: 1400,
        maxRankTitle: "expert",
        lastContestDelta: -12,
        contestsCount: 1,
        solvedEasy: null,
      });
      const [cursor] = await tx
        .select()
        .from(schema.codeforcesCursor)
        .where(eq(schema.codeforcesCursor.externalAccountId, account.id));
      expect(cursor).toMatchObject({ lastSubmissionId: 5, acceptedProblems: ["1:A", "2:A"] });
      const canaryAdapter = adapterFor(async (input) =>
        inputUrl(input).pathname.endsWith("user.info")
          ? response([{ handle: "MikeMirzayanov" }])
          : response([]),
      );
      const canary = canaryJob(codeforcesJobs(canaryAdapter).canary);
      expect(canary.name).toBe("canary.codeforces");
      expect(canary.schedule?.cron).toBe("30 6 * * *");
      await canary.handler({ kind: "canary" }, context);
      const [health] = await tx
        .select()
        .from(schema.adapterHealth)
        .where(eq(schema.adapterHealth.platform, "codeforces"));
      expect(health?.degraded).toBe(false);
    }));
  it("blocked detail attempts preserve metrics and the cursor and throw for queue backoff; replaced accounts are ignored", () =>
    withRollback(async (tx) => {
      const { account } = await seed(tx);
      const adapter = adapterFor(() =>
        Promise.resolve(new Response("Cloudflare challenge", { status: 403 })),
      );
      const context = {
        db: tx as ReturnType<typeof testDb>,
        logger,
        jobId: "test-codeforces",
        attempt: 1,
      };
      const job = codeforcesJobs(adapter).detail;
      await expect(
        job.handler({ externalAccountId: account.id, user: { handle: account.handle } }, context),
      ).rejects.toThrow("codeforces_sync_failed");
      const [state] = await tx
        .select()
        .from(schema.platformSyncState)
        .where(eq(schema.platformSyncState.externalAccountId, account.id));
      expect(state).toMatchObject({ status: "fetch_failed", failureReason: "blocked" });
      expect(
        await tx
          .select()
          .from(schema.codeforcesCursor)
          .where(eq(schema.codeforcesCursor.externalAccountId, account.id)),
      ).toHaveLength(0);
      await tx
        .update(schema.externalAccount)
        .set({ active: false })
        .where(eq(schema.externalAccount.id, account.id));
      expect(await job.handler({ externalAccountId: account.id }, context)).toEqual({
        skipped: true,
      });
    }));
});

function inputUrl(input: Parameters<typeof fetch>[0]): URL {
  return new URL(typeof input === "string" || input instanceof URL ? input : input.url);
}
