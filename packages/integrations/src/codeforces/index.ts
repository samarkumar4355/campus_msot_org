import { z } from "zod";

import {
  CODING_METRIC_KEYS,
  type AdapterErrorCode,
  type AdapterResult,
  type CodingMetrics,
  type PlatformAdapter,
} from "../adapters/types";
import {
  createHttpClient,
  HttpError,
  type HttpClient,
  type HttpClientOptions,
} from "../http/client";

export const userInfoSchema = z.object({
  handle: z.string(),
  rating: z.number().int().optional(),
  maxRating: z.number().int().optional(),
  rank: z.string().optional(),
  maxRank: z.string().optional(),
});
export const ratingChangeSchema = z.object({
  contestId: z.number().int(),
  ratingUpdateTimeSeconds: z.number().int(),
  oldRating: z.number().int(),
  newRating: z.number().int(),
});
export const submissionSchema = z.object({
  id: z.number().int().positive(),
  verdict: z.string().optional(),
  problem: z.object({ contestId: z.number().int().optional(), index: z.string() }),
});
export type CodeforcesUser = z.output<typeof userInfoSchema>;
export interface SubmissionCursor {
  readonly lastSubmissionId: number | null;
  readonly acceptedProblems: readonly string[];
}
export interface DetailSuccess {
  readonly result: AdapterResult<CodingMetrics> & { readonly ok: true };
  readonly cursor: SubmissionCursor;
}
export type DetailResult =
  DetailSuccess | { readonly result: AdapterResult<CodingMetrics> & { readonly ok: false } };
export interface CodeforcesOptions {
  readonly client?: HttpClient;
  readonly http?: HttpClientOptions;
  readonly pageSize?: number;
  readonly maxUrlLength?: number;
  readonly record?: (
    method: string,
    parameters: Readonly<Record<string, string>>,
    response: unknown,
  ) => void;
}
class ApiFailure extends Error {
  constructor(
    readonly code: AdapterErrorCode,
    readonly comment = "",
  ) {
    super(code);
  }
}
export function codeforcesError(
  error: unknown,
): AdapterResult<CodingMetrics> & { readonly ok: false } {
  if (error instanceof ApiFailure) return { ok: false, error: error.code };
  if (error instanceof HttpError) {
    const status = error.details.status;
    const headers = error.details.headers;
    if (error.details.challenge || headers?.["cf-mitigated"] === "challenge" || status === 403)
      return { ok: false, error: "blocked" };
    if (status === 429)
      return {
        ok: false,
        error: "rate_limited",
        ...(error.details.retryAfterMs !== undefined
          ? { retryAfter: Math.ceil(error.details.retryAfterMs / 1000) }
          : {}),
      };
    return { ok: false, error: "upstream_error" };
  }
  return { ok: false, error: "schema_changed" };
}
export function metricsResult(
  data: Partial<CodingMetrics>,
): AdapterResult<CodingMetrics> & { readonly ok: true } {
  return {
    ok: true,
    data,
    availability: Object.fromEntries(
      CODING_METRIC_KEYS.map((key) => [key, data[key] === undefined ? "not_available" : "ok"]),
    ) as Record<keyof CodingMetrics, "ok" | "not_available">,
    fetchedAt: new Date(),
  };
}
export function userMetrics(user: CodeforcesUser): Partial<CodingMetrics> {
  return {
    ...(user.rating !== undefined ? { rating: user.rating } : {}),
    ...(user.maxRating !== undefined ? { maxRating: user.maxRating } : {}),
    ...(user.rank !== undefined ? { rankTitle: user.rank } : {}),
    ...(user.maxRank !== undefined ? { maxRankTitle: user.maxRank } : {}),
  };
}
// Shared by every default adapter instance in a process; the runtime also supplies a PostgreSQL
// request gate so web processes, workers, retries and link validation share the same budget.
const sharedClient = createHttpClient({
  hostLimits: { "codeforces.com": { burst: 1, intervalMs: 2000 } },
});

export class CodeforcesAdapter implements PlatformAdapter<CodingMetrics> {
  readonly platform = "codeforces";
  readonly mode = "api";
  readonly version = "codeforces-1";
  private readonly client: HttpClient;
  private readonly pageSize: number;
  constructor(private readonly options: CodeforcesOptions = {}) {
    this.client =
      options.client ??
      (options.http
        ? createHttpClient({
            ...options.http,
            hostLimits: { "codeforces.com": { burst: 1, intervalMs: 2000 } },
          })
        : sharedClient);
    this.pageSize = options.pageSize ?? 200;
    if (!Number.isInteger(this.pageSize) || this.pageSize < 1 || this.pageSize > 500)
      throw new RangeError("Codeforces page size must be 1–500.");
  }
  validateHandle(input: string) {
    const handle = input.trim();
    return /^[A-Za-z0-9_.-]{3,24}$/.test(handle)
      ? { handle, url: `https://codeforces.com/profile/${handle}` }
      : { code: "invalid_handle", message: "Enter a valid Codeforces handle." };
  }
  private url(method: string, parameters: Readonly<Record<string, string>>): string {
    return `https://codeforces.com/api/${method}?${new URLSearchParams(parameters).toString()}`;
  }
  private async request<T>(
    method: string,
    parameters: Readonly<Record<string, string>>,
    resultSchema: z.ZodType<T>,
    signal: AbortSignal,
  ): Promise<T> {
    const response = await this.client.getText(this.url(method, parameters), {
      signal,
      acceptStatuses: [400, 403, 404],
    });
    if (
      response.headers["cf-mitigated"] === "challenge" ||
      /cf-chl-|just a moment|cloudflare.*challenge/i.test(response.text)
    )
      throw new ApiFailure("blocked");
    let body: unknown;
    try {
      body = JSON.parse(response.text) as unknown;
    } catch {
      throw new ApiFailure(response.status === 403 ? "blocked" : "schema_changed");
    }
    const envelope = z
      .object({
        status: z.enum(["OK", "FAILED"]),
        comment: z.string().optional(),
        result: z.unknown().optional(),
      })
      .safeParse(body);
    if (!envelope.success) throw new ApiFailure("schema_changed");
    if (envelope.data.status === "FAILED") {
      const comment = envelope.data.comment ?? "";
      const code = /not found/i.test(comment)
        ? "not_found"
        : /call limit exceeded/i.test(comment)
          ? "rate_limited"
          : "upstream_error";
      throw new ApiFailure(code, comment);
    }
    const parsed = resultSchema.safeParse(envelope.data.result);
    if (!parsed.success) throw new ApiFailure("schema_changed");
    this.options.record?.(method, parameters, { status: "OK", result: parsed.data });
    return parsed.data;
  }
  async users(
    handles: readonly string[],
    signal: AbortSignal,
  ): Promise<
    ReadonlyMap<string, CodeforcesUser | (AdapterResult<CodingMetrics> & { readonly ok: false })>
  > {
    const output = new Map<
      string,
      CodeforcesUser | (AdapterResult<CodingMetrics> & { readonly ok: false })
    >();
    const unique = [...new Set(handles.map((h) => h.toLowerCase()))];
    const chunks: string[][] = [];
    for (const handle of unique) {
      if ("code" in this.validateHandle(handle)) {
        output.set(handle, { ok: false, error: "not_found" });
        continue;
      }
      const last = chunks.at(-1);
      if (
        last &&
        this.url("user.info", {
          handles: [...last, handle].join(";"),
          checkHistoricHandles: "false",
        }).length <= (this.options.maxUrlLength ?? 1800)
      )
        last.push(handle);
      else chunks.push([handle]);
    }
    const load = async (chunk: readonly string[]): Promise<void> => {
      try {
        const users = await this.request(
          "user.info",
          { handles: chunk.join(";"), checkHistoricHandles: "false" },
          z.array(userInfoSchema),
          signal,
        );
        if (users.length !== chunk.length) throw new ApiFailure("schema_changed");
        for (const [i, handle] of chunk.entries()) {
          const user = users[i];
          if (!user || user.handle.toLowerCase() !== handle) throw new ApiFailure("schema_changed");
          output.set(handle, user);
        }
      } catch (error) {
        // One invalid handle makes the entire batch fail. Isolate it without discarding valid users.
        if (error instanceof ApiFailure && error.code === "not_found" && chunk.length > 1) {
          const missing = chunk.find((h) => error.comment.toLowerCase().includes(`[${h}]`));
          if (missing) {
            output.set(missing, { ok: false, error: "not_found" });
            await load(chunk.filter((h) => h !== missing));
          } else {
            const middle = Math.ceil(chunk.length / 2);
            await load(chunk.slice(0, middle));
            await load(chunk.slice(middle));
          }
        } else for (const handle of chunk) output.set(handle, codeforcesError(error));
      }
    };
    for (const chunk of chunks) await load(chunk);
    return output;
  }
  async detail(
    handle: string,
    user: CodeforcesUser,
    cursor: SubmissionCursor,
    signal: AbortSignal,
  ): Promise<DetailResult> {
    try {
      const ratings = await this.request(
        "user.rating",
        { handle },
        z.array(ratingChangeSchema),
        signal,
      );
      const latest = ratings.reduce<z.output<typeof ratingChangeSchema> | undefined>(
        (last, row) =>
          !last || row.ratingUpdateTimeSeconds > last.ratingUpdateTimeSeconds ? row : last,
        undefined,
      );
      const accepted = new Set(cursor.acceptedProblems);
      let lastSubmissionId = cursor.lastSubmissionId;
      let oldestPendingId: number | undefined;
      let from = 1;
      for (;;) {
        const rows = await this.request(
          "user.status",
          { handle, from: String(from), count: String(this.pageSize) },
          z.array(submissionSchema),
          signal,
        );
        let stop = false;
        for (const row of rows) {
          if (cursor.lastSubmissionId !== null && row.id <= cursor.lastSubmissionId) {
            stop = true;
            break;
          }
          lastSubmissionId = Math.max(lastSubmissionId ?? 0, row.id);
          if (row.verdict === undefined || row.verdict === "TESTING")
            oldestPendingId = Math.min(oldestPendingId ?? row.id, row.id);
          if (row.verdict === "OK" && row.problem.contestId !== undefined)
            accepted.add(`${row.problem.contestId}:${row.problem.index}`);
        }
        if (stop || rows.length < this.pageSize) break;
        from += rows.length;
      }
      return {
        result: metricsResult({
          ...userMetrics(user),
          contestsCount: ratings.length,
          ...(latest ? { lastContestDelta: latest.newRating - latest.oldRating } : {}),
          solvedTotal: accepted.size,
        }),
        // Revisit unfinished submissions after judging, while the accepted-key set prevents
        // double counting finished submissions replayed above that boundary.
        cursor: {
          lastSubmissionId:
            oldestPendingId === undefined
              ? lastSubmissionId
              : Math.min(lastSubmissionId ?? oldestPendingId, oldestPendingId - 1),
          acceptedProblems: [...accepted].sort(),
        },
      };
    } catch (error) {
      return { result: codeforcesError(error) };
    }
  }
  async fetch(
    handle: string,
    ctx: { readonly since?: Date; readonly signal: AbortSignal },
  ): Promise<AdapterResult<CodingMetrics>> {
    const user = (await this.users([handle], ctx.signal)).get(handle.toLowerCase());
    if (!user) return { ok: false, error: "schema_changed" };
    if ("ok" in user) return user;
    return (
      await this.detail(handle, user, { lastSubmissionId: null, acceptedProblems: [] }, ctx.signal)
    ).result;
  }
  async validateLive(handle: string): Promise<"valid" | "pending_first_sync" | "not_found"> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<"pending_first_sync">((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve("pending_first_sync");
      }, 3000);
    });
    try {
      const validation = this.users([handle], controller.signal).then((users) => {
        const user = users.get(handle.toLowerCase());
        return !user || ("ok" in user && user.error !== "not_found")
          ? ("pending_first_sync" as const)
          : "ok" in user
            ? ("not_found" as const)
            : ("valid" as const);
      });
      return await Promise.race([validation, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
