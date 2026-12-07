import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearGithubPublicProfileCache, fetchGithubPublicProfile } from "./public-profile";

describe("fetchGithubPublicProfile", () => {
  beforeEach(() => {
    clearGithubPublicProfileCache();
  });

  it("fetches public profile and filters out private repositories", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            login: "octocat",
            avatar_url: "https://avatars.githubusercontent.com/u/583231?v=4",
            bio: "Open source builder",
            public_repos: 12,
            followers: 42,
            following: 7,
          }),
          { status: 200, headers: { "x-ratelimit-remaining": "59" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: 1,
              name: "public-repo",
              full_name: "octocat/public-repo",
              html_url: "https://github.com/octocat/public-repo",
              description: "Public project",
              language: "TypeScript",
              stargazers_count: 10,
              forks_count: 2,
              fork: false,
              private: false,
              updated_at: "2026-12-01T00:00:00Z",
            },
            {
              id: 2,
              name: "secret-repo",
              full_name: "octocat/secret-repo",
              html_url: "https://github.com/octocat/secret-repo",
              description: "Should never appear",
              language: "TypeScript",
              stargazers_count: 0,
              forks_count: 0,
              fork: false,
              private: true,
              updated_at: "2026-12-01T00:00:00Z",
            },
          ]),
          { status: 200 },
        ),
      );

    const res = await fetchGithubPublicProfile("octocat", {
      fetchImpl: fetchMock,
      now: () => 1000,
    });
    expect(res.status).toBe("ok");
    expect(res.publicReposCount).toBe(12);
    expect(res.followers).toBe(42);
    expect(res.following).toBe(7);
    expect(res.bio).toBe("Open source builder");
    expect(res.repos).toHaveLength(1);
    expect(res.repos[0]?.name).toBe("public-repo");

    // Cached on second call
    const cached = await fetchGithubPublicProfile("octocat", {
      fetchImpl: fetchMock,
      now: () => 2000,
    });
    expect(cached.status).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("handles rate limiting and 404 gracefully", async () => {
    const rateLimitedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }));
    const limited = await fetchGithubPublicProfile("octocat", {
      fetchImpl: rateLimitedFetch,
      now: () => 1000,
    });
    expect(limited.status).toBe("rate_limited");
    expect(limited.repos).toEqual([]);

    clearGithubPublicProfileCache();
    const notFoundFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("not found", { status: 404 }));
    const missing = await fetchGithubPublicProfile("nobody", {
      fetchImpl: notFoundFetch,
      now: () => 1000,
    });
    expect(missing.status).toBe("not_found");
  });
});
