import { describe, expect, it } from "vitest";

import { CODING_METRIC_KEYS, type AdapterResult, type CodingMetrics } from "../adapters/types";
import { deriveDataState, DATA_STATES, DATA_STATE_UI, dataStateLabel } from "../data-state";
import {
  applyAdapterResult,
  applyStalenessSweep,
  initialSyncState,
  toStoredMetrics,
  type SyncStateRow,
} from "./state-machine";

const T0 = new Date("2026-11-27T06:00:00.000Z");
const HOUR = 3_600_000;
const at = (hours: number) => new Date(T0.getTime() + hours * HOUR);
const ctx = (hours = 0) => ({ now: at(hours), cadenceHours: 12, adapterVersion: "cf-1" });
const THRESHOLDS = { apiHours: 72, manualDays: 45 };

const allAvailable = (value: "ok" | "not_available" | "private") =>
  Object.fromEntries(CODING_METRIC_KEYS.map((k) => [k, value])) as Record<
    keyof CodingMetrics,
    "ok" | "not_available" | "private"
  >;

function success(data: Partial<CodingMetrics>, hours = 0): AdapterResult<CodingMetrics> {
  const availability = allAvailable("not_available");
  for (const key of Object.keys(data) as (keyof CodingMetrics)[]) availability[key] = "ok";
  return { ok: true, data, availability, fetchedAt: at(hours) };
}

describe("sync state machine (Prompt 11.3, plan.md §12.6)", () => {
  it("pending_first_sync → ok: stores reported values, NULL for everything else (never 0)", () => {
    const first = initialSyncState(T0);
    expect(first).toMatchObject({
      status: "pending_first_sync",
      lastSuccessAt: null,
      nextDueAt: T0,
    });

    const result = applyAdapterResult(first, success({ rating: 1650, solvedTotal: 0 }), ctx());
    expect(result.state).toMatchObject({
      status: "ok",
      lastAttemptAt: T0,
      lastSuccessAt: T0,
      nextDueAt: at(12),
      consecutiveFailures: 0,
      failureReason: null,
      adapterVersion: "cf-1",
    });
    expect(result.metrics?.values).toMatchObject({
      rating: 1650,
      solvedTotal: 0, // an affirmative 0 from the platform is kept
      maxRating: null,
      contestsCount: null,
      rankTitle: null,
    });
    expect(result.metrics?.availability).toMatchObject({
      rating: "ok",
      solvedTotal: "ok",
      maxRating: "not_available",
    });
    for (const value of Object.values(result.metrics!.values)) {
      expect(value === null || value === 1650 || value === 0).toBe(true);
    }
  });

  it("NULL versus 0: missing, undefined, NaN, empty strings and non-ok availability are NULL", () => {
    const stored = toStoredMetrics(
      {
        rating: Number.NaN,
        maxRating: undefined,
        rankTitle: "  ",
        stars: 0,
        solvedTotal: 12.7,
        contestsCount: 3,
      },
      { contestsCount: "private", stars: "ok" },
    );
    expect(stored.values).toMatchObject({
      rating: null,
      maxRating: null,
      rankTitle: null,
      stars: 0,
      solvedTotal: 12,
      contestsCount: null,
    });
    expect(stored.availability).toMatchObject({
      rating: "not_available",
      contestsCount: "private",
      stars: "ok",
    });
    expect(Object.keys(stored.values).sort()).toEqual([...CODING_METRIC_KEYS].sort());
  });

  it("ok → fetch_failed keeps the last good data and lastSuccessAt; backs off; recovers to ok", () => {
    const ok = applyAdapterResult(null, success({ rating: 1500 }), ctx()).state;
    const failed = applyAdapterResult(ok, { ok: false, error: "upstream_error" }, ctx(1));
    expect(failed.metrics).toBeNull(); // the stored metrics are not touched
    expect(failed.state).toMatchObject({
      status: "fetch_failed",
      lastAttemptAt: at(1),
      lastSuccessAt: T0,
      consecutiveFailures: 1,
      failureReason: "upstream_error",
      nextDueAt: at(1.5),
    });
    const failedAgain = applyAdapterResult(failed.state, { ok: false, error: "blocked" }, ctx(2));
    expect(failedAgain.state).toMatchObject({
      consecutiveFailures: 2,
      failureReason: "blocked",
      lastSuccessAt: T0,
      nextDueAt: at(3),
    });
    const recovered = applyAdapterResult(failedAgain.state, success({ rating: 1510 }, 3), ctx(3));
    expect(recovered.state).toMatchObject({
      status: "ok",
      consecutiveFailures: 0,
      failureReason: null,
      lastSuccessAt: at(3),
    });
    expect(recovered.metrics?.values.rating).toBe(1510);
  });

  it("rate_limited honours retryAfter; failure backoff is capped at the cadence", () => {
    const limited = applyAdapterResult(
      null,
      { ok: false, error: "rate_limited", retryAfter: 900 },
      ctx(),
    );
    expect(limited.state).toMatchObject({
      status: "fetch_failed",
      nextDueAt: new Date(T0.getTime() + 900_000),
    });
    let row: SyncStateRow = limited.state;
    for (let i = 0; i < 10; i++) {
      row = applyAdapterResult(row, { ok: false, error: "schema_changed" }, ctx()).state;
    }
    expect(row.consecutiveFailures).toBe(11);
    expect(row.nextDueAt).toEqual(at(12)); // never later than the 12 h cadence
    expect(row.lastSuccessAt).toBeNull(); // never succeeded: no data to keep, none invented
  });

  it("not_found keeps old data, retries in 24 h; a later success returns to ok", () => {
    const ok = applyAdapterResult(null, success({ rating: 1200 }), ctx()).state;
    const missing = applyAdapterResult(ok, { ok: false, error: "not_found" }, ctx(1));
    expect(missing.metrics).toBeNull();
    expect(missing.state).toMatchObject({
      status: "not_found",
      failureReason: "not_found",
      lastSuccessAt: T0,
      nextDueAt: at(25),
    });
    expect(
      applyAdapterResult(missing.state, success({ rating: 1200 }, 30), ctx(30)).state.status,
    ).toBe("ok");
  });

  it("all-private → private; all-not-available → not_available (values stay NULL)", () => {
    const priv = applyAdapterResult(
      null,
      { ok: true, data: {}, availability: allAvailable("private"), fetchedAt: T0 },
      ctx(),
    );
    expect(priv.state.status).toBe("private");
    expect(Object.values(priv.metrics!.values).every((v) => v === null)).toBe(true);
    const na = applyAdapterResult(
      null,
      { ok: true, data: {}, availability: allAvailable("not_available"), fetchedAt: T0 },
      ctx(),
    );
    expect(na.state.status).toBe("not_available");
  });

  it("ok → stale after the threshold (sweep), stale → ok on the next success; failures stay as they are", () => {
    const ok = applyAdapterResult(null, success({ rating: 1400 }), ctx()).state;
    expect(applyStalenessSweep(ok, THRESHOLDS, at(72))).toEqual(ok);
    const stale = applyStalenessSweep(ok, THRESHOLDS, at(73));
    expect(stale).toEqual({ ...ok, status: "stale" });
    const failed = applyAdapterResult(ok, { ok: false, error: "upstream_error" }, ctx(1)).state;
    expect(applyStalenessSweep(failed, THRESHOLDS, at(500))).toEqual(failed);
    const back = applyAdapterResult(stale, success({ rating: 1410 }, 80), ctx(80));
    expect(back.state.status).toBe("ok");
  });

  it("manual states are never changed by API results or the API sweep", () => {
    const manual: SyncStateRow = {
      ...initialSyncState(T0),
      status: "manual_verified",
      lastSuccessAt: T0,
    };
    expect(applyAdapterResult(manual, success({ rating: 9 }), ctx())).toEqual({
      state: manual,
      metrics: null,
    });
    expect(applyStalenessSweep(manual, THRESHOLDS, at(24 * 400))).toEqual(manual);
  });
});

describe("DataState mapping (plan.md §12.6)", () => {
  it("derives not_linked, pending, ok, stale (API 72 h, manual 45 days), fetch_failed with a safe reason", () => {
    const base = { thresholds: THRESHOLDS, now: at(10) };
    expect(deriveDataState({ ...base, linked: false, sync: null }).state).toBe("not_linked");
    expect(deriveDataState({ ...base, linked: true, sync: null }).state).toBe("pending_first_sync");
    const ok = { status: "ok" as const, lastSuccessAt: T0, failureReason: null };
    expect(deriveDataState({ ...base, linked: true, sync: ok })).toEqual({
      state: "ok",
      at: T0,
      reason: null,
    });
    expect(deriveDataState({ ...base, now: at(73), linked: true, sync: ok }).state).toBe("stale");
    const manual = { status: "manual_verified" as const, lastSuccessAt: T0, failureReason: null };
    expect(deriveDataState({ ...base, now: at(24 * 44), linked: true, sync: manual }).state).toBe(
      "manual_verified",
    );
    expect(deriveDataState({ ...base, now: at(24 * 46), linked: true, sync: manual }).state).toBe(
      "stale",
    );
    const failed = deriveDataState({
      ...base,
      linked: true,
      sync: { status: "fetch_failed", lastSuccessAt: T0, failureReason: "blocked" },
    });
    expect(failed).toMatchObject({ state: "fetch_failed", at: T0 });
    expect(failed.reason).toMatch(/blocked the request/);
  });

  it("has a label and UI rule for every state; pending self-reports never count for scoring", () => {
    for (const state of DATA_STATES) {
      expect(dataStateLabel(state).length).toBeGreaterThan(3);
      expect(DATA_STATE_UI[state]).toBeTruthy();
    }
    expect(dataStateLabel("ok", { relative: "3 hours ago" })).toBe("Updated 3 hours ago");
    expect(dataStateLabel("stale", { relative: "5 days ago" })).toBe("Stale: updated 5 days ago");
    expect(dataStateLabel("manual_verified", { date: "12 Nov" })).toBe(
      "Verified by campus team on 12 Nov",
    );
    expect(DATA_STATE_UI.manual_pending.countsForScoring).toBe(false);
    expect(DATA_STATE_UI.fetch_failed.showsValues).toBe(true);
    expect(DATA_STATE_UI.not_found.showsValues).toBe(false);
  });
});
