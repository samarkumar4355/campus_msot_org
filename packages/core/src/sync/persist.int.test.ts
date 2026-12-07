// Prompt 11.3 integration tests: sync-state persistence against PostgreSQL. Successes replace
// metrics (NULL for unreported fields, never 0); failures keep the last good data; staleness comes
// from settings; weekly history; adapter health from canaries; DB constraints back the rules.
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { JOB_QUEUES, schema, type Executor } from "@campus-msot/db";
import { makeCampus, makeExternalAccount, makeStudent } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";
import {
  CODING_METRIC_KEYS,
  type AdapterResult,
  type CodingMetrics,
  type PlatformAdapter,
} from "@campus-msot/integrations";

import { clearStudentRecomputes, queuedStudentRecomputes } from "../scoring/test-queue";
import { setSetting } from "../settings";
import { canaryJob, staleSweepJob } from "./jobs";
import {
  ensureSyncState,
  listAdapterHealth,
  recordAdapterResult,
  recordCanaryOutcome,
  sweepStaleSyncStates,
} from "./persist";

const T0 = new Date("2026-11-27T06:00:00.000Z");
const HOUR = 3_600_000;
const at = (hours: number) => new Date(T0.getTime() + hours * HOUR);

function success(data: Partial<CodingMetrics>, hours = 0): AdapterResult<CodingMetrics> {
  const availability = Object.fromEntries(
    CODING_METRIC_KEYS.map((k) => [k, k in data ? "ok" : "not_available"]),
  ) as Record<keyof CodingMetrics, "ok" | "not_available">;
  return { ok: true, data, availability, fetchedAt: at(hours) };
}

async function seed(db: Executor) {
  const campus = await makeCampus(db, { slug: "sync-g", name: "Sync G" });
  const student = await makeStudent(db, campus.id, { rollNo: "SYNC-001", status: "active" });
  const account = await makeExternalAccount(db, student.id, { handle: "demo_sync_cf" });
  return { student, account };
}

async function metricsRow(db: Executor, studentId: string) {
  const [row] = await db
    .select()
    .from(schema.codingMetricsCurrent)
    .where(eq(schema.codingMetricsCurrent.studentId, studentId));
  return row;
}

async function syncRow(db: Executor, accountId: string) {
  const [row] = await db
    .select()
    .from(schema.platformSyncState)
    .where(eq(schema.platformSyncState.externalAccountId, accountId));
  return row;
}

describe("sync persistence (Prompt 11.3, P11-AC-2)", () => {
  it("ignores a late failure or result from an attempt superseded by a newer success", () =>
    withRollback(async (tx) => {
      const { student, account } = await seed(tx);
      await recordAdapterResult(tx, {
        externalAccountId: account.id,
        result: success({ rating: 1800 }, 2),
        adapterVersion: "new",
        now: at(2),
      });
      const before = await metricsRow(tx, student.id);
      const late = await recordAdapterResult(tx, {
        externalAccountId: account.id,
        result: { ok: false, error: "upstream_error" },
        adapterVersion: "old",
        now: at(1),
      });
      expect(late).toEqual({ recorded: false, reason: "attempt_superseded" });
      expect(await metricsRow(tx, student.id)).toEqual(before);
      expect(await syncRow(tx, account.id)).toMatchObject({
        status: "ok",
        lastAttemptAt: at(2),
        adapterVersion: "new",
      });
    }));
  it("success writes metrics with NULL for unreported fields (never 0); a failure keeps the last good data", () =>
    withRollback(async (tx) => {
      const { student, account } = await seed(tx);
      await ensureSyncState(tx, account.id, T0);
      expect(await syncRow(tx, account.id)).toMatchObject({ status: "pending_first_sync" });

      const first = await recordAdapterResult(tx, {
        externalAccountId: account.id,
        result: success({ rating: 1543, maxRating: 1600, rankTitle: "specialist", solvedTotal: 0 }),
        adapterVersion: "test-1",
        now: T0,
      });
      expect(first).toMatchObject({
        recorded: true,
        metricsWritten: true,
        state: { status: "ok" },
      });
      expect(await queuedStudentRecomputes(tx, student.id)).toBe(1);
      const stored = await metricsRow(tx, student.id);
      expect(stored).toMatchObject({
        platform: "codeforces",
        rating: 1543,
        maxRating: 1600,
        rankTitle: "specialist",
        solvedTotal: 0, // reported as 0 by the platform
        contestsCount: null, // not reported → NULL
        solvedEasy: null,
        problemPoints: null, // derived only when all inputs are known
        source: "api",
        verifiedBy: null,
        asOf: T0,
      });
      expect(stored?.fieldAvailability).toMatchObject({
        rating: "ok",
        solvedTotal: "ok",
        contestsCount: "not_available",
      });
      expect(await syncRow(tx, account.id)).toMatchObject({
        status: "ok",
        lastSuccessAt: T0,
        nextDueAt: at(12), // settings sync.cadenceHours.codeforces default
        adapterVersion: "test-1",
      });

      await clearStudentRecomputes(tx, student.id);
      const failed = await recordAdapterResult(tx, {
        externalAccountId: account.id,
        result: { ok: false, error: "blocked" },
        adapterVersion: "test-1",
        now: at(13),
      });
      expect(failed).toMatchObject({ recorded: true, metricsWritten: false });
      expect(await queuedStudentRecomputes(tx, student.id)).toBe(1);
      expect(await metricsRow(tx, student.id)).toMatchObject({ rating: 1543, asOf: T0 });
      expect(await syncRow(tx, account.id)).toMatchObject({
        status: "fetch_failed",
        failureReason: "blocked",
        lastSuccessAt: T0,
        lastAttemptAt: at(13),
        consecutiveFailures: 1,
      });

      // No code path wrote a 0 for missing data.
      const zeros = await tx.execute<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM coding_metrics_current
        WHERE contests_count = 0 OR solved_easy = 0 OR global_rank = 0 OR stars = 0`);
      expect(zeros.rows[0]?.n).toBe(0);
    }));

  it("keeps one weekly history row; an unlinked account is never written", () =>
    withRollback(async (tx) => {
      const { student, account } = await seed(tx);
      for (const hours of [0, 24, 24 * 6]) {
        await recordAdapterResult(tx, {
          externalAccountId: account.id,
          result: success({ rating: 1500 + hours }, hours),
          adapterVersion: "test-1",
          now: at(hours),
        });
      }
      const history = () =>
        tx
          .select()
          .from(schema.codingMetricsHistory)
          .where(eq(schema.codingMetricsHistory.studentId, student.id));
      expect(await history()).toHaveLength(1);
      await recordAdapterResult(tx, {
        externalAccountId: account.id,
        result: success({ rating: 1700 }, 24 * 7),
        adapterVersion: "test-1",
        now: at(24 * 7),
      });
      expect((await history()).map((h) => h.rating).sort()).toEqual([1500, 1700]);
      expect((await metricsRow(tx, student.id))?.rating).toBe(1700);

      await tx
        .update(schema.externalAccount)
        .set({ active: false })
        .where(eq(schema.externalAccount.id, account.id));
      const late = await recordAdapterResult(tx, {
        externalAccountId: account.id,
        result: success({ rating: 9999 }),
        adapterVersion: "test-1",
        now: at(24 * 8),
      });
      expect(late).toEqual({ recorded: false, reason: "account_inactive" });
      expect((await metricsRow(tx, student.id))?.rating).toBe(1700);
    }));

  it("stale sweep uses the threshold from settings and only touches ok rows", () =>
    withRollback(async (tx) => {
      const { account } = await seed(tx);
      await recordAdapterResult(tx, {
        externalAccountId: account.id,
        result: success({ rating: 1400 }),
        adapterVersion: "test-1",
        now: T0,
      });
      expect(await sweepStaleSyncStates(tx, at(72))).toBe(0);
      await setSetting(tx, "sync.stalenessThresholds", { apiHours: 24, manualDays: 45 });
      expect(await sweepStaleSyncStates(tx, at(25))).toBe(1);
      expect((await syncRow(tx, account.id))?.status).toBe("stale");

      // A failed refresh keeps fetch_failed; the sweep does not overwrite it.
      await recordAdapterResult(tx, {
        externalAccountId: account.id,
        result: { ok: false, error: "upstream_error" },
        adapterVersion: "test-1",
        now: at(26),
      });
      expect(await sweepStaleSyncStates(tx, at(200))).toBe(0);
      expect((await syncRow(tx, account.id))?.status).toBe("fetch_failed");
    }));

  it("the database refuses rows that break the rules", () =>
    withRollback(async (tx) => {
      const { student, account } = await seed(tx);
      // Each violation runs in its own savepoint so the test transaction stays usable.
      const attempt = (fn: (sp: Executor) => Promise<unknown>) =>
        tx.transaction(async (sp) => {
          await fn(sp);
        });
      await expect(
        attempt((sp) =>
          sp.execute(sql`INSERT INTO platform_sync_state (external_account_id, failure_reason)
            VALUES (${account.id}, 'Cloudflare said: <html>…')`),
        ),
      ).rejects.toThrow();
      await expect(
        attempt((sp) =>
          sp.insert(schema.codingMetricsCurrent).values({
            studentId: student.id,
            platform: "codeforces",
            source: "api",
            verifiedBy: student.id,
            asOf: T0,
          }),
        ),
      ).rejects.toThrow();
      await expect(
        attempt((sp) =>
          sp.insert(schema.adapterHealth).values({ platform: "codeforces", degraded: true }),
        ),
      ).rejects.toThrow();
    }));

  it("canary: failure marks the adapter degraded (shown on /hq/jobs), the next success clears it", () =>
    withRollback(async (tx) => {
      const results: AdapterResult<CodingMetrics>[] = [
        { ok: false, error: "schema_changed" },
        success({ rating: 3500 }),
      ];
      const adapter: PlatformAdapter<CodingMetrics> = {
        platform: "codeforces",
        mode: "api",
        version: "test-1",
        validateHandle: (input) => ({
          handle: input,
          url: `https://codeforces.com/profile/${input}`,
        }),
        fetch: () => Promise.resolve(results.shift()!),
      };
      const job = canaryJob({
        adapter,
        handle: "public_canary",
        expect: (d) => d.rating !== undefined,
      });
      expect(job.name).toBe("canary.codeforces");
      expect(job.schedule?.cron).toBe("30 6 * * *");
      const context = {
        db: tx as never,
        logger: { info: () => undefined } as never,
        jobId: "j1",
        attempt: 1,
      };
      expect(await job.handler({ kind: "canary" }, context)).toEqual({
        ok: false,
        reason: "schema_changed",
      });
      expect(await listAdapterHealth(tx)).toEqual([
        expect.objectContaining({
          platform: "codeforces",
          degraded: true,
          failureReason: "schema_changed",
        }),
      ]);
      expect(await job.handler({ kind: "canary" }, context)).toEqual({ ok: true });
      const [health] = await listAdapterHealth(tx);
      expect(health).toMatchObject({ degraded: false, failureReason: null });
      expect(health?.lastCanaryOkAt).toBeInstanceOf(Date);

      await recordCanaryOutcome(tx, "codeforces", {
        ok: false,
        checkedAt: at(1),
        reason: "timeout",
      });
      expect((await listAdapterHealth(tx))[0]).toMatchObject({
        degraded: true,
        failureReason: "timeout",
      });
    }));

  it("every sync queue is created by the migration (JOB_QUEUES)", () => {
    expect(JOB_QUEUES).toContain(staleSweepJob.name);
    expect(staleSweepJob.schedule?.cron).toBe("5 * * * *");
  });
});
