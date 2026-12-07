import { describe, expect, it } from "vitest";

import {
  createHttpClient,
  DEFAULT_USER_AGENT,
  HttpError,
  parseRetryAfter,
  TokenBucket,
  type HttpLogger,
} from "./client";

/** A fake clock: `sleep` advances time instead of waiting. */
function fakeClock(start = 1_000_000) {
  let t = start;
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleep: (ms: number) => {
      sleeps.push(ms);
      t += ms;
      return Promise.resolve();
    },
    sleeps,
  };
}

function capturingLogger() {
  const lines: { level: string; fields: Record<string, unknown>; message: string }[] = [];
  const logger: HttpLogger = {
    info: (fields, message) => lines.push({ level: "info", fields, message }),
    warn: (fields, message) => lines.push({ level: "warn", fields, message }),
  };
  return { logger, lines };
}

type Step = Response | Error | ((init: RequestInit) => Promise<Response>);

function scriptedFetch(steps: Step[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    calls.push({
      url: typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      init: init ?? {},
    });
    const step = steps.shift();
    if (!step) throw new Error("no more scripted responses");
    if (step instanceof Error) throw step;
    if (typeof step === "function") return step(init ?? {});
    return step;
  }) as typeof fetch;
  return { fn, calls };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

describe("shared HTTP client (Prompt 11.3, P11-AC-2)", () => {
  it("sends the generic User-Agent, refuses http:// and returns parsed JSON", async () => {
    const clock = fakeClock();
    const { fn, calls } = scriptedFetch([json(200, { status: "OK", result: [1] })]);
    const client = createHttpClient({ fetch: fn, now: clock.now, sleep: clock.sleep });
    const res = await client.getJson<{ status: string }>(
      "https://codeforces.com/api/user.info?handles=a",
    );
    expect(res.json.status).toBe("OK");
    expect((calls[0]!.init.headers as Record<string, string>)["user-agent"]).toBe(
      DEFAULT_USER_AGENT,
    );
    expect(DEFAULT_USER_AGENT).toBe("CampusMSOT-Sync/1.0");
    expect(calls[0]!.init.redirect).toBe("manual");
    await expect(client.getText("http://codeforces.com/api")).rejects.toBeInstanceOf(HttpError);
  });

  it("retries 503 and network errors with jitter (at most 3 retries), then fails", async () => {
    const clock = fakeClock();
    const { fn, calls } = scriptedFetch([
      new TypeError("fetch failed"),
      json(503, {}),
      json(502, {}),
      json(503, {}),
    ]);
    const client = createHttpClient({
      fetch: fn,
      now: clock.now,
      sleep: clock.sleep,
      random: () => 0.5,
      defaultHostLimit: { burst: 100, intervalMs: 1 },
    });
    const error = await client.getText("https://codeforces.com/api/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).details).toMatchObject({ status: 503, attempts: 4 });
    expect(calls).toHaveLength(4);
    // Full jitter with random 0.5 and base 500 ms: 250, 500, 1000.
    expect(clock.sleeps).toEqual([250, 500, 1000]);
  });

  it("recovers when a retry succeeds and honours Retry-After on 429", async () => {
    const clock = fakeClock();
    const { fn } = scriptedFetch([json(429, {}, { "retry-after": "7" }), json(200, { ok: true })]);
    const client = createHttpClient({
      fetch: fn,
      now: clock.now,
      sleep: clock.sleep,
      random: () => 0,
      defaultHostLimit: { burst: 100, intervalMs: 1 },
    });
    const res = await client.getJson<{ ok: boolean }>("https://codeforces.com/api/x");
    expect(res).toMatchObject({ status: 200, attempts: 2, json: { ok: true } });
    expect(clock.sleeps).toEqual([7000]);
  });

  it("does not retry 4xx (except 429), and gives up when Retry-After is longer than the cap", async () => {
    const clock = fakeClock();
    const notFound = scriptedFetch([json(404, {})]);
    const client = createHttpClient({ fetch: notFound.fn, now: clock.now, sleep: clock.sleep });
    await expect(client.getText("https://codeforces.com/x")).rejects.toMatchObject({
      kind: "http_status",
      details: { status: 404, attempts: 1 },
    });
    expect(notFound.calls).toHaveLength(1);

    const longWait = scriptedFetch([json(429, {}, { "retry-after": "3600" })]);
    const capped = createHttpClient({
      fetch: longWait.fn,
      now: clock.now,
      sleep: clock.sleep,
      maxBackoffMs: 60_000,
    });
    await expect(capped.getText("https://codeforces.com/x")).rejects.toMatchObject({
      details: { status: 429, retryAfterMs: 3_600_000 },
    });
    expect(longWait.calls).toHaveLength(1);

    // An accepted status (e.g. Codeforces answers 400 for an unknown handle) is a normal response.
    const accepted = scriptedFetch([json(400, { status: "FAILED" })]);
    const lenient = createHttpClient({ fetch: accepted.fn, now: clock.now, sleep: clock.sleep });
    await expect(
      lenient.getJson("https://codeforces.com/x", { acceptStatuses: [400] }),
    ).resolves.toMatchObject({ status: 400 });
  });

  it("caps responses at 1 MB (declared or streamed) and refuses redirects", async () => {
    const clock = fakeClock();
    const big = "x".repeat(1024 * 1024 + 1);
    const declared = scriptedFetch([
      new Response("x", { status: 200, headers: { "content-length": String(big.length) } }),
    ]);
    const client = createHttpClient({ fetch: declared.fn, now: clock.now, sleep: clock.sleep });
    await expect(client.getText("https://codeforces.com/x")).rejects.toMatchObject({
      kind: "too_large",
    });

    const streamed = scriptedFetch([new Response(big, { status: 200 })]);
    const client2 = createHttpClient({ fetch: streamed.fn, now: clock.now, sleep: clock.sleep });
    await expect(client2.getText("https://codeforces.com/x")).rejects.toMatchObject({
      kind: "too_large",
    });
    expect(streamed.calls).toHaveLength(1); // a too-large body is not retried

    const redirect = scriptedFetch([
      new Response(null, { status: 302, headers: { location: "https://evil.example/" } }),
    ]);
    const client3 = createHttpClient({ fetch: redirect.fn, now: clock.now, sleep: clock.sleep });
    await expect(client3.getText("https://codeforces.com/x")).rejects.toMatchObject({
      kind: "redirect",
    });
  });

  it("times out an attempt after 10 s and retries it", async () => {
    const hang = (init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const { fn, calls } = scriptedFetch([hang, json(200, {})]);
    const client = createHttpClient({
      fetch: fn,
      timeoutMs: 20,
      sleep: () => Promise.resolve(),
      defaultHostLimit: { burst: 100, intervalMs: 1 },
    });
    const res = await client.getText("https://codeforces.com/x");
    expect(res.attempts).toBe(2);
    expect(calls).toHaveLength(2);
  });

  it("logs host, path and status only: never query strings, headers or bodies", async () => {
    const clock = fakeClock();
    const { logger, lines } = capturingLogger();
    const { fn } = scriptedFetch([json(500, { secret: "body-secret" }), json(200, { ok: 1 })]);
    const client = createHttpClient({
      fetch: fn,
      now: clock.now,
      sleep: clock.sleep,
      logger,
      defaultHostLimit: { burst: 100, intervalMs: 1 },
    });
    await client.getText("https://api.github.com/graphql?access_token=tok-SECRET", {
      headers: { authorization: "Bearer tok-SECRET" },
    });
    const text = JSON.stringify(lines);
    expect(text).not.toContain("tok-SECRET");
    expect(text).not.toContain("body-secret");
    expect(text).not.toContain("access_token");
    expect(lines.map((l) => l.fields.event)).toEqual(["http.retry", "http.response"]);
    expect(lines[1]!.fields).toMatchObject({
      host: "api.github.com",
      path: "/graphql",
      status: 200,
    });
  });

  it("token bucket: bursts, then one request per interval per host", async () => {
    const clock = fakeClock(0);
    const bucket = new TokenBucket({ burst: 1, intervalMs: 2000 }, clock.now, clock.sleep);
    const starts: number[] = [];
    await Promise.all(
      [0, 1, 2].map(async () => {
        await bucket.take();
        starts.push(clock.now());
      }),
    );
    expect(starts).toEqual([0, 2000, 4000]);

    const { fn } = scriptedFetch([json(200, {}), json(200, {}), json(200, {})]);
    const client = createHttpClient({
      fetch: fn,
      now: clock.now,
      sleep: clock.sleep,
      hostLimits: { "codeforces.com": { burst: 1, intervalMs: 2000 } },
    });
    const before = clock.now();
    await client.getText("https://codeforces.com/a");
    await client.getText("https://codeforces.com/b");
    await client.getText("https://other.example/c"); // other hosts are not delayed
    expect(clock.now() - before).toBe(2000);
  });

  it("parses Retry-After seconds and HTTP dates", () => {
    expect(parseRetryAfter("120", 0)).toBe(120_000);
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4_000)).toBe(6_000);
    expect(parseRetryAfter("soon", 0)).toBeUndefined();
    expect(parseRetryAfter(null, 0)).toBeUndefined();
  });
});
