import { z } from "zod";

import { ValidationError } from "../authz/errors";
import { isTrackingQueryParam, MAX_EXTERNAL_URL_LENGTH, parseSafeExternalUrl } from "../url";

export type SafeHttpsUrlResult =
  | { readonly ok: true; readonly href: string; readonly url: URL; readonly hostname: string }
  | { readonly ok: false; readonly reason: string; readonly message: string };

/**
 * Validate and normalize a user-supplied URL for PRIV-06 (plan.md §10.5, §11.2):
 * - `https:` only (`http:`, `javascript:`, `data:` etc. rejected)
 * - no embedded username/password credentials
 * - length ≤ 2048 characters
 * - strips known tracking parameters (`utm_*`, `fbclid`, `gclid`, etc.)
 */
export function parseSafeHttpsUrl(input: unknown): SafeHttpsUrlResult {
  const base = parseSafeExternalUrl(input);
  if (!base.ok) {
    const messages: Record<typeof base.reason, string> = {
      empty: "Enter an https:// URL.",
      too_long: `URLs can be at most ${MAX_EXTERNAL_URL_LENGTH} characters.`,
      invalid: "Enter a valid https:// URL.",
      not_https: "Only https:// URLs are allowed.",
      credentials: "URLs must not contain credentials.",
      no_host: "Enter a valid https:// URL.",
    };
    return { ok: false, reason: base.reason, message: messages[base.reason] };
  }

  const cleaned = new URL(base.url.href);
  const keysToDelete: string[] = [];
  for (const key of cleaned.searchParams.keys()) {
    if (isTrackingQueryParam(key)) {
      keysToDelete.push(key);
    }
  }
  for (const key of keysToDelete) {
    cleaned.searchParams.delete(key);
  }

  const href = cleaned.href;
  if (href.length > MAX_EXTERNAL_URL_LENGTH) {
    return {
      ok: false,
      reason: "too_long",
      message: `URLs can be at most ${MAX_EXTERNAL_URL_LENGTH} characters.`,
    };
  }

  return { ok: true, href, url: cleaned, hostname: cleaned.hostname };
}

/** Validate `input` and return the cleaned `https://` href, or throw {@link ValidationError}. */
export function safeHttpsUrl(input: unknown): string {
  const result = parseSafeHttpsUrl(input);
  if (!result.ok) {
    throw new ValidationError(result.message, [{ path: "url", message: result.message }]);
  }
  return result.href;
}

/** Zod schema backed by {@link parseSafeHttpsUrl} (returns cleaned `https://` URL). */
export const safeHttpsUrlSchema = z.string().transform((value, ctx) => {
  const result = parseSafeHttpsUrl(value);
  if (!result.ok) {
    ctx.addIssue({ code: "custom", message: result.message });
    return z.NEVER;
  }
  return result.href;
});

export { isTrackingQueryParam, MAX_EXTERNAL_URL_LENGTH };
