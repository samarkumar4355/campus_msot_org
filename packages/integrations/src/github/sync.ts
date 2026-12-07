import { z } from "zod";

import {
  GithubClient,
  GithubError,
  githubFailure,
  githubIdSchema,
  githubLoginSchema,
  type GithubTransportOptions,
} from "./client";

const date = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
const githubUrl = z.url().refine((value) => {
  const url = new URL(value);
  return (
    url.protocol === "https:" && url.hostname === "github.com" && !url.username && !url.password
  );
});
const ownerSchema = z.object({
  databaseId: githubIdSchema,
  login: z.string().min(1),
  __typename: z.enum(["User", "Organization"]),
  url: githubUrl,
});
const repositorySchema = z.object({
  databaseId: githubIdSchema,
  nameWithOwner: z.string(),
  isPrivate: z.literal(false),
  isFork: z.boolean(),
  url: githubUrl,
  owner: ownerSchema,
});
const pageInfoSchema = z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() });
const graphqlPrSchema = z.object({
  fullDatabaseId: githubIdSchema,
  id: z.string().min(1),
  number: z.number().int().positive(),
  title: z.string(),
  url: githubUrl,
  state: z.enum(["OPEN", "CLOSED", "MERGED"]),
  merged: z.boolean(),
  mergedAt: date.nullable(),
  closedAt: date.nullable(),
  createdAt: date,
  updatedAt: date,
  isDraft: z.boolean(),
  author: z.object({ databaseId: githubIdSchema, login: z.string(), __typename: z.string() }),
  repository: repositorySchema,
  labels: z.object({ nodes: z.array(z.object({ name: z.string() })), pageInfo: pageInfoSchema }),
});
export interface GithubPr {
  readonly githubId: string;
  readonly nodeId: string;
  readonly number: number;
  readonly title: string;
  readonly htmlUrl: string;
  readonly state: "open" | "closed";
  readonly mergedAt: Date | null;
  readonly closedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly isDraft: boolean;
  readonly authorGithubId: string;
  readonly authorLogin: string;
  readonly authorIsBot: boolean;
  readonly labels: readonly string[];
  readonly repository: {
    readonly githubId: string;
    readonly fullName: string;
    readonly isFork: boolean;
    readonly htmlUrl: string;
    readonly owner: {
      readonly githubId: string;
      readonly login: string;
      readonly type: "User" | "Organization";
      readonly htmlUrl: string;
    };
  };
}
export interface GithubSyncData {
  readonly githubUserId: string;
  readonly login: string;
  readonly prs: readonly GithubPr[];
  readonly contributions365d: number;
  readonly restrictedContributions365d: number;
  readonly fetchedAt: Date;
}
export type GithubSyncResult =
  | { readonly ok: true; readonly data: GithubSyncData }
  | { readonly ok: false; readonly error: GithubError };

export const GITHUB_PR_QUERY = `query PullRequests($query:String!,$after:String){
  search(type:ISSUE_ADVANCED,query:$query,first:100,after:$after){ issueCount pageInfo{hasNextPage endCursor}
    nodes{...on PullRequest{fullDatabaseId id number title url state merged mergedAt closedAt createdAt updatedAt isDraft
      author{__typename login ...on User{databaseId} ...on Bot{databaseId}}
      labels(first:100){nodes{name} pageInfo{hasNextPage endCursor}}
      repository{databaseId nameWithOwner isPrivate isFork url owner{__typename login url ...on User{databaseId} ...on Organization{databaseId}}}
    }}
  }
}`;
export const GITHUB_CONTRIBUTIONS_QUERY = `query Contributions($login:String!,$from:DateTime!,$to:DateTime!){
  user(login:$login){databaseId login contributionsCollection(from:$from,to:$to){contributionCalendar{totalContributions} restrictedContributionsCount}}
}`;

export function splitGithubWindow(
  from: Date,
  to: Date,
): readonly [readonly [Date, Date], readonly [Date, Date]] {
  const low = Math.floor(from.getTime() / 1000),
    high = Math.floor(to.getTime() / 1000);
  if (high <= low) throw new GithubError("schema_changed");
  const middle = Math.floor((low + high) / 2);
  return [
    [new Date(low * 1000), new Date(middle * 1000)],
    [new Date((middle + 1) * 1000), new Date(high * 1000)],
  ];
}
const timestamp = (value: Date): string => value.toISOString().replace(/\.\d{3}Z$/, "Z");
export function githubSearch(login: string, from: Date, to: Date, since?: Date): string {
  githubLoginSchema.parse(login);
  return [
    `is:pr`,
    `author:${login}`,
    `is:public`,
    `created:${timestamp(from)}..${timestamp(to)}`,
    ...(since ? [`updated:>=${timestamp(new Date(since.getTime() - 86_400_000))}`] : []),
  ].join(" AND ");
}

export class GithubAdapter {
  readonly version = "1";
  readonly client: GithubClient;
  constructor(options: GithubTransportOptions = {}) {
    this.client = new GithubClient(options);
  }

  private async labels(
    pr: z.output<typeof graphqlPrSchema>,
    signal?: AbortSignal,
  ): Promise<readonly string[]> {
    const labels = pr.labels.nodes.map((label) => label.name);
    let page = pr.labels.pageInfo;
    const seen = new Set<string>();
    while (page.hasNextPage) {
      if (!page.endCursor || seen.has(page.endCursor)) throw new GithubError("schema_changed");
      seen.add(page.endCursor);
      const raw = await this.client.graphql(
        "query Labels($id:ID!,$after:String!){node(id:$id){...on PullRequest{labels(first:100,after:$after){nodes{name} pageInfo{hasNextPage endCursor}}}}}",
        { id: pr.id, after: page.endCursor },
        signal,
      );
      const next = z.object({ node: z.object({ labels: graphqlPrSchema.shape.labels }) }).parse(raw)
        .node.labels;
      labels.push(...next.nodes.map((label) => label.name));
      page = next.pageInfo;
    }
    return labels;
  }
  private async graphqlWindow(
    login: string,
    from: Date,
    to: Date,
    since: Date | undefined,
    signal?: AbortSignal,
  ): Promise<GithubPr[]> {
    const query = githubSearch(login, from, to, since);
    const rows: GithubPr[] = [];
    const seen = new Set<string>();
    let after: string | null = null;
    do {
      const raw = await this.client.graphql(GITHUB_PR_QUERY, { query, after }, signal);
      const search = z
        .object({
          search: z.object({
            issueCount: z.number().int().nonnegative(),
            nodes: z.array(z.unknown()),
            pageInfo: pageInfoSchema,
          }),
        })
        .parse(raw).search;
      if (search.issueCount > 1000) {
        const windows = splitGithubWindow(from, to);
        return [
          ...(await this.graphqlWindow(login, windows[0][0], windows[0][1], since, signal)),
          ...(await this.graphqlWindow(login, windows[1][0], windows[1][1], since, signal)),
        ];
      }
      for (const node of search.nodes) {
        const pr = graphqlPrSchema.parse(node);
        if (pr.merged !== (pr.mergedAt !== null)) throw new GithubError("schema_changed");
        rows.push({
          githubId: pr.fullDatabaseId,
          nodeId: pr.id,
          number: pr.number,
          title: pr.title,
          htmlUrl: pr.url,
          state: pr.state === "OPEN" ? "open" : "closed",
          mergedAt: pr.mergedAt,
          closedAt: pr.closedAt,
          createdAt: pr.createdAt,
          updatedAt: pr.updatedAt,
          isDraft: pr.isDraft,
          authorGithubId: pr.author.databaseId,
          authorLogin: pr.author.login,
          authorIsBot: pr.author.__typename === "Bot",
          labels: await this.labels(pr, signal),
          repository: {
            githubId: pr.repository.databaseId,
            fullName: pr.repository.nameWithOwner,
            isFork: pr.repository.isFork,
            htmlUrl: pr.repository.url,
            owner: {
              githubId: pr.repository.owner.databaseId,
              login: pr.repository.owner.login,
              type: pr.repository.owner.__typename,
              htmlUrl: pr.repository.owner.url,
            },
          },
        });
      }
      if (!search.pageInfo.hasNextPage) break;
      after = search.pageInfo.endCursor;
      if (!after || seen.has(after)) throw new GithubError("schema_changed");
      seen.add(after);
    } while (after);
    return rows;
  }
  private async restWindow(
    login: string,
    from: Date,
    to: Date,
    since: Date | undefined,
    signal?: AbortSignal,
  ): Promise<GithubPr[]> {
    const rows: GithubPr[] = [];
    for (let page = 1; page <= 10; page++) {
      const params = new URLSearchParams({
        q: githubSearch(login, from, to, since),
        per_page: "100",
        page: String(page),
        advanced_search: "true",
      });
      const search = z
        .object({
          total_count: z.number().int().nonnegative(),
          incomplete_results: z.boolean(),
          items: z.array(
            z.object({ number: z.number().int().positive(), repository_url: z.string() }),
          ),
        })
        .parse(await this.client.rest(`/search/issues?${params.toString()}`, signal));
      if (search.incomplete_results) throw new GithubError("upstream_error");
      if (search.total_count > 1000) {
        const windows = splitGithubWindow(from, to);
        return [
          ...(await this.restWindow(login, windows[0][0], windows[0][1], since, signal)),
          ...(await this.restWindow(login, windows[1][0], windows[1][1], since, signal)),
        ];
      }
      for (const item of search.items) {
        const repositoryPath = new URL(item.repository_url);
        if (
          repositoryPath.origin !== "https://api.github.com" ||
          !/^\/repos\/[\w.-]+\/[\w.-]+$/.test(repositoryPath.pathname)
        )
          throw new GithubError("schema_changed");
        const pr = restPrSchema.parse(
          await this.client.rest(`${repositoryPath.pathname}/pulls/${item.number}`, signal),
        );
        const repo = restRepositorySchema.parse(
          await this.client.rest(repositoryPath.pathname, signal),
        );
        rows.push({
          githubId: pr.id,
          nodeId: pr.node_id,
          number: pr.number,
          title: pr.title,
          htmlUrl: pr.html_url,
          state: pr.state,
          mergedAt: pr.merged_at,
          closedAt: pr.closed_at,
          createdAt: pr.created_at,
          updatedAt: pr.updated_at,
          isDraft: pr.draft,
          authorGithubId: pr.user.id,
          authorLogin: pr.user.login,
          authorIsBot: pr.user.type === "Bot",
          labels: pr.labels.map((label) => label.name),
          repository: {
            githubId: repo.id,
            fullName: repo.full_name,
            isFork: repo.fork,
            htmlUrl: repo.html_url,
            owner: {
              githubId: repo.owner.id,
              login: repo.owner.login,
              type: repo.owner.type,
              htmlUrl: repo.owner.html_url,
            },
          },
        });
      }
      if (page * 100 >= search.total_count) return rows;
    }
    return rows;
  }
  async sync(
    login: string,
    options: {
      readonly since?: Date;
      readonly signal?: AbortSignal;
      readonly now?: Date;
      readonly githubUserId?: string;
    } = {},
  ): Promise<GithubSyncResult> {
    try {
      githubLoginSchema.parse(login);
      if (options.githubUserId) {
        const identity = z
          .object({ id: githubIdSchema, login: githubLoginSchema })
          .parse(
            await this.client.rest(
              `/user/${githubIdSchema.parse(options.githubUserId)}`,
              options.signal,
            ),
          );
        if (identity.id !== options.githubUserId) throw new GithubError("schema_changed");
        login = identity.login;
      }
      const now = new Date(Math.floor((options.now ?? new Date()).getTime() / 1000) * 1000);
      const from = new Date(now.getTime() - 365 * 86_400_000);
      const user = z
        .object({
          user: z
            .object({
              databaseId: githubIdSchema,
              login: githubLoginSchema,
              contributionsCollection: z.object({
                contributionCalendar: z.object({
                  totalContributions: z.number().int().nonnegative(),
                }),
                restrictedContributionsCount: z.number().int().nonnegative(),
              }),
            })
            .nullable(),
        })
        .parse(
          await this.client.graphql(
            GITHUB_CONTRIBUTIONS_QUERY,
            { login, from: from.toISOString(), to: now.toISOString() },
            options.signal,
          ),
        ).user;
      if (!user) throw new GithubError("not_found");
      let prs: GithubPr[];
      try {
        prs = await this.graphqlWindow(
          user.login,
          new Date("2008-01-01T00:00:00Z"),
          now,
          options.since,
          options.signal,
        );
      } catch (error) {
        const failure = githubFailure(error);
        if (
          failure.code === "rate_limited" ||
          failure.code === "not_found" ||
          failure.code === "credentials_missing"
        )
          throw failure;
        prs = await this.restWindow(
          user.login,
          new Date("2008-01-01T00:00:00Z"),
          now,
          options.since,
          options.signal,
        );
      }
      return {
        ok: true,
        data: {
          githubUserId: user.databaseId,
          login: user.login,
          prs: [...new Map(prs.map((pr) => [pr.githubId, pr])).values()],
          contributions365d: user.contributionsCollection.contributionCalendar.totalContributions,
          restrictedContributions365d: user.contributionsCollection.restrictedContributionsCount,
          fetchedAt: now,
        },
      };
    } catch (error) {
      return { ok: false, error: githubFailure(error) };
    }
  }
}
const restUserSchema = z.object({ id: githubIdSchema, login: z.string(), type: z.string() });
const restPrSchema = z.object({
  id: githubIdSchema,
  node_id: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  html_url: githubUrl,
  state: z.enum(["open", "closed"]),
  merged_at: date.nullable(),
  closed_at: date.nullable(),
  created_at: date,
  updated_at: date,
  draft: z.boolean(),
  user: restUserSchema,
  labels: z.array(z.object({ name: z.string() })),
});
const restRepositorySchema = z.object({
  id: githubIdSchema,
  full_name: z.string(),
  private: z.literal(false),
  fork: z.boolean(),
  html_url: githubUrl,
  owner: restUserSchema.extend({ type: z.enum(["User", "Organization"]), html_url: githubUrl }),
});
