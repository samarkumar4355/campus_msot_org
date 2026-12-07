import { z } from "zod";

const publicUserSchema = z.object({
  login: z.string(),
  avatar_url: z.string().url().nullable().optional(),
  bio: z.string().nullable().optional(),
  public_repos: z.number().int().nonnegative().nullable().optional(),
  followers: z.number().int().nonnegative().nullable().optional(),
  following: z.number().int().nonnegative().nullable().optional(),
  html_url: z.string().url().optional(),
});

const publicRepoSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  full_name: z.string(),
  html_url: z.string().url(),
  description: z.string().nullable().optional(),
  language: z.string().nullable().optional(),
  stargazers_count: z.number().int().nonnegative().default(0),
  forks_count: z.number().int().nonnegative().default(0),
  fork: z.boolean().default(false),
  private: z.boolean().default(false),
  updated_at: z.string().nullable().optional(),
});

export interface GithubPublicRepo {
  readonly id: number;
  readonly name: string;
  readonly fullName: string;
  readonly htmlUrl: string;
  readonly description: string | null;
  readonly language: string | null;
  readonly stars: number;
  readonly forks: number;
  readonly isFork: boolean;
  readonly updatedAt: string | null;
}

export interface GithubPublicProfileResult {
  readonly status: "ok" | "not_found" | "rate_limited" | "unavailable";
  readonly avatarUrl: string | null;
  readonly bio: string | null;
  readonly publicReposCount: number | null;
  readonly followers: number | null;
  readonly following: number | null;
  readonly repos: readonly GithubPublicRepo[];
  readonly fetchedAt: Date | null;
}

interface CacheEntry {
  readonly expiresAt: number;
  readonly value: GithubPublicProfileResult;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const profileCache = new Map<string, CacheEntry>();
let rateLimitedUntil = 0;

function unavailableResult(
  status: "not_found" | "rate_limited" | "unavailable",
): GithubPublicProfileResult {
  return {
    status,
    avatarUrl: null,
    bio: null,
    publicReposCount: null,
    followers: null,
    following: null,
    repos: [],
    fetchedAt: null,
  };
}

export function clearGithubPublicProfileCache(): void {
  profileCache.clear();
  rateLimitedUntil = 0;
}

export async function fetchGithubPublicProfile(
  login: string,
  options: { readonly fetchImpl?: typeof fetch; readonly now?: () => number } = {},
): Promise<GithubPublicProfileResult> {
  const normalized = login.trim().toLowerCase();
  if (!normalized || !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(normalized)) {
    return unavailableResult("not_found");
  }

  const now = (options.now ?? Date.now)();
  const cached = profileCache.get(normalized);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  if (rateLimitedUntil > now) {
    return cached?.value ?? unavailableResult("rate_limited");
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "campus-msot",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const token = process.env.GITHUB_SYNC_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const userRes = await fetchFn(
      `https://api.github.com/users/${encodeURIComponent(normalized)}`,
      {
        headers,
        signal: AbortSignal.timeout(5000),
      },
    );

    if (userRes.status === 404) {
      const res = unavailableResult("not_found");
      profileCache.set(normalized, { expiresAt: now + CACHE_TTL_MS, value: res });
      return res;
    }
    if (userRes.status === 403 || userRes.status === 429) {
      const resetHeader = userRes.headers.get("x-ratelimit-reset");
      const resetMs = resetHeader ? Number(resetHeader) * 1000 : now + 5 * 60 * 1000;
      rateLimitedUntil = Number.isFinite(resetMs) ? Math.max(now + 60_000, resetMs) : now + 300_000;
      return cached?.value ?? unavailableResult("rate_limited");
    }
    if (!userRes.ok) {
      return cached?.value ?? unavailableResult("unavailable");
    }

    const userJson: unknown = await userRes.json();
    const user = publicUserSchema.parse(userJson);

    let repos: GithubPublicRepo[] = [];
    const remaining = userRes.headers.get("x-ratelimit-remaining");
    if (remaining !== "0") {
      const reposRes = await fetchFn(
        `https://api.github.com/users/${encodeURIComponent(normalized)}/repos?type=public&sort=updated&per_page=8`,
        { headers, signal: AbortSignal.timeout(5000) },
      );
      if (reposRes.ok) {
        const reposJson: unknown = await reposRes.json();
        const parsedRepos = z.array(publicRepoSchema).safeParse(reposJson);
        if (parsedRepos.success) {
          repos = parsedRepos.data
            .filter((repo) => !repo.private)
            .map((repo) => ({
              id: repo.id,
              name: repo.name,
              fullName: repo.full_name,
              htmlUrl: repo.html_url,
              description: repo.description ?? null,
              language: repo.language ?? null,
              stars: repo.stargazers_count,
              forks: repo.forks_count,
              isFork: repo.fork,
              updatedAt: repo.updated_at ?? null,
            }));
        }
      }
    }

    const result: GithubPublicProfileResult = {
      status: "ok",
      avatarUrl: user.avatar_url ?? null,
      bio: user.bio ?? null,
      publicReposCount: user.public_repos ?? null,
      followers: user.followers ?? null,
      following: user.following ?? null,
      repos,
      fetchedAt: new Date(now),
    };
    profileCache.set(normalized, { expiresAt: now + CACHE_TTL_MS, value: result });
    return result;
  } catch {
    return cached?.value ?? unavailableResult("unavailable");
  }
}
