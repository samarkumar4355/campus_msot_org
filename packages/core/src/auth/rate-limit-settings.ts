// Effective authentication rate limits (plan.md §10.1 item 8), read from the `rateLimits.auth`
// system setting that HQ edits in /hq/settings (Prompt 7.4). The setting's defaults equal the
// plan.md values, so behaviour is unchanged until HQ edits it.
import { type Executor } from "@campus-msot/db";

import { createLogger } from "../log";
import { getSetting, SETTINGS, type SettingValue } from "../settings";

export interface RateWindow {
  readonly limit: number;
  readonly windowSec: number;
}

export interface EffectiveAuthRateLimits {
  readonly loginPerEmail: RateWindow;
  readonly loginPerIp: RateWindow;
  readonly activationPerEmail: RateWindow;
  readonly activationPerIp: RateWindow;
  readonly resetPerEmail: RateWindow;
  readonly rollNumberAttemptsPerToken: number;
}

const log = createLogger({ name: "auth-rate-limits" });

function toEffective(value: SettingValue<"rateLimits.auth">): EffectiveAuthRateLimits {
  const w = (x: { limit: number; windowMinutes: number }): RateWindow => ({
    limit: x.limit,
    windowSec: x.windowMinutes * 60,
  });
  return {
    loginPerEmail: w(value.loginPerEmail),
    loginPerIp: w(value.loginPerIp),
    activationPerEmail: w(value.activationPerEmail),
    activationPerIp: w(value.activationPerIp),
    resetPerEmail: w(value.resetPerEmail),
    rollNumberAttemptsPerToken: value.rollNumberAttemptsPerToken,
  };
}

/**
 * Current limits. A stored value that fails its schema (only possible through a manual DB edit)
 * falls back to the defaults and is logged, so sign-in is never left unthrottled or broken.
 */
export async function loadAuthRateLimits(
  db: Executor | undefined,
): Promise<EffectiveAuthRateLimits> {
  try {
    return toEffective(await getSetting(db, "rateLimits.auth"));
  } catch (error) {
    log.error(
      {
        event: "auth.rate_limit_setting_invalid",
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "invalid rateLimits.auth setting; using defaults",
    );
    return toEffective(SETTINGS["rateLimits.auth"].default);
  }
}
