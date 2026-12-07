/**
 * Platform adapter contract (Prompt 11.3; plan.md §12.8). Every adapter is pure apart from its
 * HTTP calls through the shared client; persistence lives in `@campus-msot/core/sync`.
 */

/** Platforms with an `external_account` row (plan.md §9.5). */
export type Platform = "github" | "leetcode" | "codeforces" | "codechef" | "gfg" | "hackerrank";

export type AdapterMode = "api" | "manual" | "unofficial";

/**
 * Coding metrics as stored in `coding_metrics_current` (plan.md §9.5). Every field is optional:
 * an adapter returns only what the platform affirmatively reports. A missing field is stored as
 * NULL ("not available"), never as 0 (plan.md §12.6).
 */
export interface CodingMetrics {
  readonly rating: number;
  readonly maxRating: number;
  readonly rankTitle: string;
  readonly maxRankTitle: string;
  readonly lastContestDelta: number;
  readonly stars: number;
  readonly solvedTotal: number;
  readonly solvedEasy: number;
  readonly solvedMedium: number;
  readonly solvedHard: number;
  readonly contestsCount: number;
  readonly globalRank: number;
  readonly streakCurrent: number;
  readonly streakMax: number;
}

export const CODING_METRIC_KEYS = [
  "rating",
  "maxRating",
  "rankTitle",
  "maxRankTitle",
  "lastContestDelta",
  "stars",
  "solvedTotal",
  "solvedEasy",
  "solvedMedium",
  "solvedHard",
  "contestsCount",
  "globalRank",
  "streakCurrent",
  "streakMax",
] as const satisfies readonly (keyof CodingMetrics)[];

export type FieldAvailability = "ok" | "not_available" | "private";

export type AdapterErrorCode =
  "not_found" | "rate_limited" | "upstream_error" | "blocked" | "schema_changed";

export type AdapterResult<T> =
  | {
      readonly ok: true;
      readonly data: Partial<T>;
      readonly availability: Readonly<Record<keyof T, FieldAvailability>>;
      readonly fetchedAt: Date;
    }
  | {
      readonly ok: false;
      readonly error: AdapterErrorCode;
      /** Seconds the platform asked us to wait (rate limits). */
      readonly retryAfter?: number;
    };

export interface HandleValidationError {
  readonly code: string;
  readonly message: string;
}

export interface PlatformAdapter<TMetrics> {
  readonly platform: Platform;
  readonly mode: AdapterMode;
  /** Bumped when parsing changes; stored as `platform_sync_state.adapter_version`. */
  readonly version: string;
  validateHandle(input: string): { handle: string; url: string } | HandleValidationError;
  fetch(
    handle: string,
    ctx: { readonly since?: Date; readonly signal: AbortSignal },
  ): Promise<AdapterResult<TMetrics>>;
}
