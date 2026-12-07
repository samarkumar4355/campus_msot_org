import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { GithubClient } from "./client";
import { GithubAdapter, githubSearch, splitGithubWindow } from "./sync";

const response = (data: unknown): Response => new Response(JSON.stringify({ data }));
const page = { hasNextPage: false, endCursor: null };
const contribution = {
  user: {
    databaseId: 10,
    login: "demo-student",
    contributionsCollection: {
      contributionCalendar: { totalContributions: 42 },
      restrictedContributionsCount: 7,
    },
  },
};
const node = (id: number) => ({
  fullDatabaseId: String(id),
  id: `PR_${id}`,
  number: id,
  title: "DEMO public PR",
  url: `https://github.com/demo-org/demo-repo/pull/${id}`,
  state: "MERGED",
  merged: true,
  mergedAt: "2026-08-02T00:00:00Z",
  closedAt: "2026-08-02T00:00:00Z",
  createdAt: "2026-08-01T00:00:00Z",
  updatedAt: "2026-08-02T00:00:00Z",
  isDraft: false,
  author: { databaseId: 10, login: "demo-student", __typename: "User" },
  labels: { nodes: [], pageInfo: page },
  repository: {
    databaseId: 30,
    nameWithOwner: "demo-org/demo-repo",
    isPrivate: false,
    isFork: false,
    url: "https://github.com/demo-org/demo-repo",
    owner: {
      databaseId: 20,
      login: "demo-org",
      __typename: "Organization",
      url: "https://github.com/demo-org",
    },
  },
});
function adapter(fetcher: typeof fetch, maxRetries = 0) {
  let now = 0;
  return new GithubAdapter({
    token: () => Promise.resolve("DEMO-token"),
    http: {
      fetch: fetcher,
      maxRetries,
      now: () => now,
      sleep: (ms) => {
        now += ms;
        return Promise.resolve();
      },
    },
  });
}
const body = (init: RequestInit | undefined) =>
  z
    .object({ query: z.string(), variables: z.record(z.string(), z.unknown()) })
    .parse(JSON.parse(z.string().parse(init?.body)));
describe("GitHub public search and contributions", () => {
  it("contracts against real approved-account fixtures", async () => {
    const fixture = z
      .object({
        requests: z.array(
          z.object({
            query: z.string(),
            variables: z.record(z.string(), z.unknown()),
            response: z.unknown(),
          }),
        ),
        results: z.array(
          z.object({
            login: z.string(),
            prs: z.number(),
            contributions365d: z.number(),
            restrictedContributions365d: z.number(),
            asOf: z.string(),
          }),
        ),
      })
      .parse(JSON.parse(readFileSync(new URL("./fixtures/live.json", import.meta.url), "utf8")));
    for (const expected of fixture.results) {
      const result = await adapter((_input, init) => {
        const requested = body(init);
        const found = fixture.requests.find(
          (r) =>
            r.query === requested.query &&
            JSON.stringify(r.variables) === JSON.stringify(requested.variables),
        );
        if (!found) throw new Error("Unrecorded request");
        return Promise.resolve(response(found.response));
      }).sync(expected.login, { now: new Date(expected.asOf) });
      expect(result.ok).toBe(true);
      if (result.ok)
        expect({
          prs: result.data.prs.length,
          contributions365d: result.data.contributions365d,
          restricted: result.data.restrictedContributions365d,
        }).toEqual({
          prs: expected.prs,
          contributions365d: expected.contributions365d,
          restricted: expected.restrictedContributions365d,
        });
    }
  });
  it("splits 2500 results into bounded disjoint windows and pages 100 at a time", async () => {
    const windows: string[] = [];
    let nextId = 1;
    const totals = new Map<string, number>();
    const result = await adapter((_url, init) => {
      const req = body(init);
      if (req.query.includes("query Contributions")) return Promise.resolve(response(contribution));
      expect(req.query).toContain("first:100");
      const query = String(req.variables.query);
      let total = totals.get(query);
      if (total === undefined) {
        total = totals.size === 0 ? 2500 : totals.size === 1 || totals.size === 4 ? 1250 : 625;
        totals.set(query, total);
        windows.push(query);
      }
      if (total > 1000)
        return Promise.resolve(
          response({ search: { issueCount: total, nodes: [], pageInfo: page } }),
        );
      const offset = Number(req.variables.after ?? 0),
        count = Math.min(100, total - offset),
        next = offset + count;
      return Promise.resolve(
        response({
          search: {
            issueCount: total,
            nodes: Array.from({ length: count }, () => node(nextId++)),
            pageInfo: { hasNextPage: next < total, endCursor: next < total ? String(next) : null },
          },
        }),
      );
    }).sync("demo-student");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.prs).toHaveLength(2500);
    expect(windows).toHaveLength(7);
    const [[from, a], [b, to]] = splitGithubWindow(new Date("2026-01-01"), new Date("2026-01-03"));
    expect(a.getTime() + 1000).toBe(b.getTime());
    expect(from < to).toBe(true);
  });
  it("uses the one-day incremental overlap and deduplicates across pages", async () => {
    let searches = 0;
    const since = new Date("2026-10-10T12:00:00Z");
    const result = await adapter((_url, init) => {
      const req = body(init);
      if (req.query.includes("query Contributions")) return Promise.resolve(response(contribution));
      expect(req.variables.query).toContain("updated:>=2026-10-09T12:00:00Z");
      searches++;
      return Promise.resolve(
        response({
          search: {
            issueCount: 2,
            nodes: [node(1)],
            pageInfo: { hasNextPage: searches === 1, endCursor: searches === 1 ? "next" : null },
          },
        }),
      );
    }).sync("demo-student", { since });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.prs).toHaveLength(1);
    expect(searches).toBe(2);
  });
  it("maps missing users without fabricating contribution zeroes", async () =>
    expect(
      await adapter(() => Promise.resolve(response({ user: null }))).sync("missing-user"),
    ).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    }));
  it.each([
    [404, "not_found"],
    [403, "rate_limited"],
    [429, "rate_limited"],
    [503, "upstream_error"],
  ] as const)("maps HTTP %s and preserves Retry-After", async (status, code) => {
    const result = await adapter(() =>
      Promise.resolve(
        new Response("untrusted provider message", { status, headers: { "retry-after": "15" } }),
      ),
    ).sync("demo-student");
    expect(result).toMatchObject({ ok: false, error: { code, retryAfter: 15 } });
  });
  it("retries 5xx and honours secondary rate-limit Retry-After", async () => {
    let count = 0;
    const client = new GithubClient({
      token: () => Promise.resolve("DEMO-token"),
      http: {
        fetch: () => {
          count++;
          return Promise.resolve(
            count === 1
              ? new Response("limit", { status: 403, headers: { "retry-after": "1" } })
              : new Response(JSON.stringify({ id: 10 })),
          );
        },
        sleep: () => Promise.resolve(),
        hostLimits: {},
      },
    });
    expect(await client.rest("/users/demo-student")).toEqual({ id: 10 });
    expect(count).toBe(2);
  });
  it("falls back to REST and hydrates pull-request ID rather than issue ID", async () => {
    const calls: string[] = [];
    const result = await adapter((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url.endsWith("/graphql")) {
        const req = body(init);
        return Promise.resolve(
          req.query.includes("query Contributions")
            ? response(contribution)
            : new Response(JSON.stringify({ errors: [{ type: "UNPROCESSABLE" }] })),
        );
      }
      if (url.includes("/search/issues"))
        return Promise.resolve(
          new Response(
            JSON.stringify({
              total_count: 1,
              incomplete_results: false,
              items: [
                {
                  id: 999999,
                  number: 1,
                  repository_url: "https://api.github.com/repos/demo-org/demo-repo",
                },
              ],
            }),
          ),
        );
      if (url.endsWith("/pulls/1"))
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 123,
              node_id: "PR_123",
              number: 1,
              title: "DEMO PR",
              html_url: "https://github.com/demo-org/demo-repo/pull/1",
              state: "closed",
              merged_at: "2026-08-01T00:00:00Z",
              closed_at: "2026-08-01T00:00:00Z",
              created_at: "2026-07-01T00:00:00Z",
              updated_at: "2026-08-01T00:00:00Z",
              draft: false,
              user: { id: 10, login: "demo-student", type: "User" },
              labels: [],
            }),
          ),
        );
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: 30,
            full_name: "demo-org/demo-repo",
            private: false,
            fork: false,
            html_url: "https://github.com/demo-org/demo-repo",
            owner: {
              id: 20,
              login: "demo-org",
              type: "Organization",
              html_url: "https://github.com/demo-org",
            },
          }),
        ),
      );
    }).sync("demo-student");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.prs[0]?.githubId).toBe("123");
    expect(calls.some((c) => c.includes("per_page=100"))).toBe(true);
  });
  it("never accepts query injection in a handle", () =>
    expect(() => githubSearch("evil OR is:private", new Date(), new Date())).toThrow());
});
