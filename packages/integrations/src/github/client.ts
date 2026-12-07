import { createPrivateKey, sign } from "node:crypto";

import { z } from "zod";

import {
  createHttpClient,
  HttpError,
  parseRetryAfter,
  type HttpClient,
  type HttpClientOptions,
} from "../http/client";

import type { AdapterErrorCode } from "../adapters/types";

export const githubIdSchema = z
  .union([z.string().regex(/^[1-9]\d*$/), z.number().int().positive().max(Number.MAX_SAFE_INTEGER)])
  .transform(String);
export const githubLoginSchema = z.string().regex(/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i);
export const githubIdentitySchema = z.object({ id: githubIdSchema, login: githubLoginSchema });
export type GithubIdentity = z.output<typeof githubIdentitySchema>;

export class GithubError extends Error {
  override name = "GithubError";
  constructor(
    readonly code: AdapterErrorCode | "credentials_missing" | "oauth_failed",
    readonly retryAfter?: number,
  ) {
    super(code);
  }
}
export function githubFailure(error: unknown): GithubError {
  if (error instanceof GithubError) return error;
  if (error instanceof HttpError)
    return new GithubError(
      error.details.status === 404
        ? "not_found"
        : error.details.status === 403 || error.details.status === 429
          ? "rate_limited"
          : "upstream_error",
      error.details.retryAfterMs === undefined
        ? undefined
        : Math.ceil(error.details.retryAfterMs / 1000),
    );
  return new GithubError("schema_changed");
}
export interface GithubTransportOptions {
  readonly http?: HttpClientOptions;
  readonly token?: () => Promise<string>;
  readonly record?: (
    query: string,
    variables: Readonly<Record<string, unknown>>,
    response: unknown,
  ) => void;
}
export class GithubClient {
  readonly http: HttpClient;
  private cachedToken: { readonly value: string; readonly expiresAt: number } | undefined;
  constructor(private readonly options: GithubTransportOptions = {}) {
    this.http = createHttpClient({
      hostLimits: { "api.github.com": { burst: 1, intervalMs: 2200 } },
      ...options.http,
    });
  }
  async token(): Promise<string> {
    if (this.options.token) return this.options.token();
    if (process.env.GITHUB_SYNC_TOKEN?.trim()) return process.env.GITHUB_SYNC_TOKEN.trim();
    if (this.cachedToken && this.cachedToken.expiresAt > Date.now() + 60_000)
      return this.cachedToken.value;
    const appId = process.env.GITHUB_APP_ID;
    const installationId = process.env.GITHUB_APP_INSTALLATION_ID;
    const key = process.env.GITHUB_APP_PRIVATE_KEY;
    if (!appId || !installationId || !key || !/^\d+$/.test(appId) || !/^\d+$/.test(installationId))
      throw new GithubError("credentials_missing");
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: object): string =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const payload = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 540, iss: appId })}`;
    try {
      const jwt = `${payload}.${sign("RSA-SHA256", Buffer.from(payload), createPrivateKey(key.replaceAll("\\n", "\n"))).toString("base64url")}`;
      const response = await this.http.getJson(
        `https://api.github.com/app/installations/${installationId}/access_tokens`,
        {
          method: "POST",
          body: JSON.stringify({ permissions: { metadata: "read" } }),
          headers: {
            authorization: `Bearer ${jwt}`,
            "content-type": "application/json",
            "x-github-api-version": "2026-03-10",
          },
        },
      );
      const parsed = z
        .object({ token: z.string().min(1), expires_at: z.iso.datetime() })
        .parse(response.json);
      this.cachedToken = { value: parsed.token, expiresAt: Date.parse(parsed.expires_at) };
      return parsed.token;
    } catch (error) {
      throw error instanceof HttpError
        ? githubFailure(error)
        : new GithubError("credentials_missing");
    }
  }
  async rest(path: string, signal?: AbortSignal): Promise<unknown> {
    if (!path.startsWith("/") || path.startsWith("//")) throw new GithubError("schema_changed");
    try {
      return (
        await this.http.getJson(`https://api.github.com${path}`, {
          signal,
          headers: {
            authorization: `Bearer ${await this.token()}`,
            "x-github-api-version": "2026-03-10",
          },
        })
      ).json;
    } catch (error) {
      throw githubFailure(error);
    }
  }
  async graphql(
    query: string,
    variables: Readonly<Record<string, unknown>>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    try {
      const response = await this.http.getJson("https://api.github.com/graphql", {
        method: "POST",
        body: JSON.stringify({ query, variables }),
        signal,
        headers: {
          authorization: `Bearer ${await this.token()}`,
          "content-type": "application/json",
        },
      });
      const envelope = z
        .object({
          data: z.unknown().optional(),
          errors: z.array(z.object({ type: z.string().optional() })).optional(),
        })
        .parse(response.json);
      if (envelope.errors?.length) {
        const limited = envelope.errors.some((error) => error.type === "RATE_LIMITED");
        const retryAfterMs = parseRetryAfter(response.headers["retry-after"], Date.now());
        throw new GithubError(
          envelope.errors.some((error) => error.type === "NOT_FOUND")
            ? "not_found"
            : limited
              ? "rate_limited"
              : "schema_changed",
          limited && retryAfterMs !== undefined ? Math.ceil(retryAfterMs / 1000) : undefined,
        );
      }
      this.options.record?.(query, variables, envelope.data);
      return envelope.data;
    } catch (error) {
      throw githubFailure(error);
    }
  }
}

export interface GithubOauthConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly callbackUrl: string;
}
export async function exchangeGithubCode(
  config: GithubOauthConfig,
  code: string,
  verifier: string,
  options: HttpClientOptions = {},
): Promise<GithubIdentity> {
  const http = createHttpClient({ ...options, maxRetries: 0 });
  try {
    const response = await http.getJson("https://github.com/login/oauth/access_token", {
      method: "POST",
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: config.callbackUrl,
        code_verifier: verifier,
      }),
      headers: { "content-type": "application/json" },
    });
    const token = z
      .object({
        access_token: z.string().min(1),
        scope: z.string(),
        token_type: z.literal("bearer"),
      })
      .parse(response.json);
    if (token.scope.trim()) throw new GithubError("oauth_failed");
    const user = await http.getJson("https://api.github.com/user", {
      headers: { authorization: `Bearer ${token.access_token}` },
    });
    return githubIdentitySchema.parse(user.json);
  } catch {
    throw new GithubError("oauth_failed");
  }
}
