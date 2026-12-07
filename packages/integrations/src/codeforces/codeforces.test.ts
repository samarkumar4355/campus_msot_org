import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { CodeforcesAdapter } from "./index";

const fixtureSchema = z.object({
  succeeded: z.literal(true),
  handles: z.array(z.string()),
  requests: z.array(
    z.object({
      method: z.string(),
      parameters: z.record(z.string(), z.string()),
      response: z.unknown(),
    }),
  ),
  results: z.record(
    z.string(),
    z.object({
      ok: z.literal(true),
      data: z.record(z.string(), z.union([z.number(), z.string()])),
    }),
  ),
});
const fixture = fixtureSchema.parse(
  JSON.parse(readFileSync(new URL("./fixtures/live.json", import.meta.url), "utf8")) as unknown,
);
function clientWith(
  fetcher: typeof fetch,
  options: { pageSize?: number; maxUrlLength?: number } = {},
) {
  let now = 0;
  return new CodeforcesAdapter({
    ...options,
    http: {
      fetch: fetcher,
      now: () => now,
      sleep: (ms) => {
        now += ms;
        return Promise.resolve();
      },
      maxRetries: 0,
    },
  });
}
const response = (result: unknown): Promise<Response> =>
  Promise.resolve(new Response(JSON.stringify({ status: "OK", result })));
afterEach(() => vi.useRealTimers());

describe("Codeforces contracts recorded from the official live API", () => {
  for (const handle of fixture.handles)
    it(`replays the complete ${handle} run and independently verifies solved and contest totals`, async () => {
      const fetcher: typeof fetch = async (input) => {
        const url = inputUrl(input);
        const method = url.pathname.split("/").at(-1);
        const parameters = Object.fromEntries(url.searchParams);
        const recorded = fixture.requests.find(
          (row) =>
            row.method === method &&
            JSON.stringify(Object.entries(row.parameters).sort()) ===
              JSON.stringify(Object.entries(parameters).sort()),
        );
        if (!recorded)
          throw new Error(`Unrecorded contract request: ${url.pathname} ${url.search}`);
        return Promise.resolve(new Response(JSON.stringify(recorded.response)));
      };
      const adapter = clientWith(fetcher);
      const users = await adapter.users(fixture.handles, new AbortController().signal);
      const user = users.get(handle.toLowerCase());
      expect(user).toBeDefined();
      if (!user || "ok" in user) throw new Error("Recorded live handle failed contract parsing");
      const outcome = await adapter.detail(
        handle,
        user,
        { lastSubmissionId: null, acceptedProblems: [] },
        new AbortController().signal,
      );
      expect(outcome.result.ok).toBe(true);
      if (!outcome.result.ok) return;
      expect(outcome.result.data).toEqual(fixture.results[handle]?.data);
      const rows = fixture.requests
        .filter((row) => row.method === "user.status" && row.parameters.handle === handle)
        .flatMap(
          (row) =>
            z
              .object({
                result: z.array(
                  z.object({
                    id: z.number(),
                    verdict: z.string().optional(),
                    problem: z.object({ contestId: z.number().optional(), index: z.string() }),
                  }),
                ),
              })
              .parse(row.response).result,
        );
      const solved = new Set(
        rows
          .filter((row) => row.verdict === "OK" && row.problem.contestId !== undefined)
          .map((row) => `${row.problem.contestId}:${row.problem.index}`),
      );
      expect(outcome.result.data.solvedTotal).toBe(solved.size);
      if ("cursor" in outcome)
        expect(outcome.cursor.lastSubmissionId).toBe(Math.max(...rows.map((row) => row.id)));
    });
});

describe("Codeforces adapter edge cases", () => {
  it("revisits pending verdicts after judging without counting an accepted problem twice", async () => {
    let judged = false;
    const adapter = clientWith(async (input) =>
      inputUrl(input).pathname.endsWith("user.rating")
        ? response([])
        : response([
            { id: 9, ...(judged ? { verdict: "OK" } : {}), problem: { contestId: 10, index: "B" } },
            { id: 8, verdict: "OK", problem: { contestId: 10, index: "A" } },
          ]),
    );
    const first = await adapter.detail(
      "tourist",
      { handle: "tourist" },
      { lastSubmissionId: null, acceptedProblems: [] },
      new AbortController().signal,
    );
    if (!("cursor" in first)) throw new Error("Expected first detail success");
    expect(first.result.data.solvedTotal).toBe(1);
    expect(first.cursor.lastSubmissionId).toBe(8);
    judged = true;
    const second = await adapter.detail(
      "tourist",
      { handle: "tourist" },
      first.cursor,
      new AbortController().signal,
    );
    expect(second).toMatchObject({
      result: { ok: true, data: { solvedTotal: 2 } },
      cursor: { lastSubmissionId: 9, acceptedProblems: ["10:A", "10:B"] },
    });
  });
  it("isolates an invalid batched handle and preserves the other users", async () => {
    const calls: string[] = [];
    const adapter = clientWith(async (input) => {
      const handles = inputUrl(input).searchParams.get("handles")!;
      calls.push(handles);
      if (handles.includes("missing"))
        return new Response(
          JSON.stringify({
            status: "FAILED",
            comment: "handles: User with handle [missing] not found",
          }),
          { status: 400 },
        );
      return response(handles.split(";").map((handle) => ({ handle, rating: 1000 })));
    });
    const users = await adapter.users(["Tourist", "missing", "Benq"], new AbortController().signal);
    expect(calls).toEqual(["tourist;missing;benq", "tourist;benq"]);
    expect(users.get("missing")).toEqual({ ok: false, error: "not_found" });
    expect(users.get("benq")).toMatchObject({ rating: 1000 });
  });
  it("chunks semicolon batches by encoded URL length", async () => {
    const urls: string[] = [];
    const adapter = clientWith(
      async (input) => {
        const url = inputUrl(input);
        urls.push(url.href);
        return response(
          url.searchParams
            .get("handles")!
            .split(";")
            .map((handle) => ({ handle })),
        );
      },
      { maxUrlLength: 120 },
    );
    await adapter.users(
      ["aaaaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbbbbb", "cccccccccccccccccccccccc"],
      new AbortController().signal,
    );
    expect(urls.length).toBeGreaterThan(1);
    expect(urls.every((url) => url.length <= 120)).toBe(true);
  });
  it("paginates until the saved ID, deduplicates accepted problems, and excludes rejected/unknown contest problems", async () => {
    const offsets: string[] = [];
    const adapter = clientWith(
      async (input) => {
        const url = inputUrl(input);
        if (url.pathname.endsWith("user.rating"))
          return response([
            { contestId: 10, ratingUpdateTimeSeconds: 100, oldRating: 1000, newRating: 990 },
          ]);
        const from = url.searchParams.get("from")!;
        offsets.push(from);
        const rows =
          from === "1"
            ? [
                { id: 9, verdict: "OK", problem: { contestId: 10, index: "A" } },
                { id: 8, verdict: "OK", problem: { contestId: 10, index: "A" } },
              ]
            : [
                { id: 7, verdict: "WRONG_ANSWER", problem: { contestId: 10, index: "B" } },
                { id: 6, verdict: "OK", problem: { contestId: 11, index: "A" } },
              ];
        return response(rows);
      },
      { pageSize: 2 },
    );
    const result = await adapter.detail(
      "tourist",
      { handle: "tourist" },
      { lastSubmissionId: 6, acceptedProblems: ["11:A"] },
      new AbortController().signal,
    );
    expect(offsets).toEqual(["1", "3"]);
    expect(result.result).toMatchObject({
      ok: true,
      data: { solvedTotal: 2, contestsCount: 1, lastContestDelta: -10 },
    });
    expect(result).toMatchObject({
      cursor: { lastSubmissionId: 9, acceptedProblems: ["10:A", "11:A"] },
    });
  });
  it.each([
    [403, "<html>Just a moment...</html>", "blocked"],
    [503, "Service unavailable", "upstream_error"],
    [503, "<html>Just a moment...</html>", "blocked"],
    [429, "limited", "rate_limited"],
    [200, "<html>cf-chl-challenge</html>", "blocked"],
    [200, '{"status":"OK","result":[{"handle":"tourist","rating":"broken"}]}', "schema_changed"],
    [200, '{"status":"FAILED","comment":"Call limit exceeded"}', "rate_limited"],
  ] as const)("maps HTTP %s to %s", async (status, body, error) => {
    const adapter = clientWith(() => Promise.resolve(new Response(body, { status })));
    expect(await adapter.fetch("tourist", { signal: new AbortController().signal })).toEqual({
      ok: false,
      error,
    });
  });
  it("spaces concurrent requests and retry attempts at least two seconds apart", async () => {
    let now = 0;
    const starts: number[] = [];
    const adapter = new CodeforcesAdapter({
      http: {
        now: () => now,
        sleep: (ms) => {
          now += ms;
          return Promise.resolve();
        },
        fetch: async (input) => {
          starts.push(now);
          if (starts.length === 1) return new Response("Unavailable", { status: 503 });
          return response([{ handle: inputUrl(input).searchParams.get("handles") }]);
        },
        maxRetries: 1,
        random: () => 0,
      },
    });
    await Promise.all([
      adapter.users(["tourist"], new AbortController().signal),
      adapter.users(["benq"], new AbortController().signal),
    ]);
    expect(starts).toHaveLength(3);
    expect(starts.slice(1).every((time, i) => time - starts[i]! >= 2000)).toBe(true);
  });
  it("accepts a 3-second validation timeout as pending_first_sync", async () => {
    vi.useFakeTimers();
    const adapter = clientWith(
      async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), {
            once: true,
          });
        }),
    );
    const pending = adapter.validateLive("tourist");
    await vi.advanceTimersByTimeAsync(3000);
    expect(await pending).toBe("pending_first_sync");
  });
  it("keeps unrated metrics unavailable and affirmative empty totals zero", async () => {
    const adapter = clientWith(async (input) =>
      inputUrl(input).pathname.endsWith("user.info")
        ? response([{ handle: "unrated" }])
        : response([]),
    );
    const result = await adapter.fetch("unrated", { signal: new AbortController().signal });
    expect(result).toMatchObject({
      ok: true,
      data: { contestsCount: 0, solvedTotal: 0 },
      availability: {
        rating: "not_available",
        maxRating: "not_available",
        maxRankTitle: "not_available",
        lastContestDelta: "not_available",
      },
    });
    if (result.ok) expect(result.data.rating).toBeUndefined();
  });
});

function inputUrl(input: Parameters<typeof fetch>[0]): URL {
  return new URL(typeof input === "string" || input instanceof URL ? input : input.url);
}
