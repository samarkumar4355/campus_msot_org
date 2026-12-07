/**
 * Canary convention (Prompt 11.3; plan.md §12.7): one daily job per adapter fetches one known
 * public profile. A failure, or data that no longer has the expected shape, marks the adapter
 * `degraded` (shown on `/hq/jobs`); the last good data of every student is kept. Adapters register
 * a `CanaryDefinition` next to their code (Codeforces in Prompt 11.4).
 */
import type { AdapterErrorCode, Platform, PlatformAdapter } from "./adapters/types";

/** Daily at 06:30 Asia/Kolkata (the worker schedules every cron in IST). */
export const CANARY_DEFAULT_CRON = "30 6 * * *";
/** A canary run gives up after this long (it shares the adapter's HTTP client and limits). */
export const CANARY_TIMEOUT_MS = 60_000;

export function canaryQueueName(platform: Platform): `canary.${Platform}` {
  return `canary.${platform}`;
}

export interface CanaryDefinition<TMetrics> {
  readonly adapter: PlatformAdapter<TMetrics>;
  /** A stable, public profile documented with the adapter (never a student's handle). */
  readonly handle: string;
  readonly cron?: string;
  /** The returned data still looks like the platform we integrated with (e.g. a rating exists). */
  readonly expect: (data: Partial<TMetrics>) => boolean;
}

export type CanaryFailureReason = AdapterErrorCode | "unexpected_shape" | "timeout" | "exception";

export type CanaryOutcome =
  | { readonly ok: true; readonly checkedAt: Date }
  | { readonly ok: false; readonly checkedAt: Date; readonly reason: CanaryFailureReason };

export async function runCanary<TMetrics>(
  definition: CanaryDefinition<TMetrics>,
  options: {
    readonly now?: () => Date;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
  } = {},
): Promise<CanaryOutcome> {
  const now = options.now ?? (() => new Date());
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? CANARY_TIMEOUT_MS);
  try {
    const result = await definition.adapter.fetch(definition.handle, {
      signal: AbortSignal.any([controller.signal, ...(options.signal ? [options.signal] : [])]),
    });
    if (!result.ok) return { ok: false, checkedAt: now(), reason: result.error };
    if (!definition.expect(result.data)) {
      return { ok: false, checkedAt: now(), reason: "unexpected_shape" };
    }
    return { ok: true, checkedAt: now() };
  } catch {
    return {
      ok: false,
      checkedAt: now(),
      reason: controller.signal.aborted ? "timeout" : "exception",
    };
  } finally {
    clearTimeout(timer);
  }
}
