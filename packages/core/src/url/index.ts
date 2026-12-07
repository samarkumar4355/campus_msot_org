import { z } from "zod";

/**
 * User-supplied external links (plan.md §10.5 "Malicious links"): `https:` only (`http:` is
 * rejected), no embedded credentials, at most 2048 characters. Pure and dependency-light, so it is
 * safe to import from client components. Platform-specific host/path patterns (§11.2) build on this.
 */
export const MAX_EXTERNAL_URL_LENGTH = 2048;

export type SafeUrlRejection =
  "empty" | "too_long" | "invalid" | "not_https" | "credentials" | "no_host";

export type SafeUrlResult =
  { ok: true; url: URL; href: string; hostname: string } | { ok: false; reason: SafeUrlRejection };

export function parseSafeExternalUrl(input: unknown): SafeUrlResult {
  if (typeof input !== "string" || input.trim() === "") return { ok: false, reason: "empty" };
  const raw = input.trim();
  if (raw.length > MAX_EXTERNAL_URL_LENGTH) return { ok: false, reason: "too_long" };
  // Control characters and whitespace inside a URL are a common smuggling trick ("java\tscript:").
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) return { ok: false, reason: "invalid" };

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "not_https" };
  if (url.username !== "" || url.password !== "") return { ok: false, reason: "credentials" };
  if (url.hostname === "") return { ok: false, reason: "no_host" };
  return { ok: true, url, href: url.href, hostname: url.hostname };
}

const REJECTION_MESSAGES: Record<SafeUrlRejection, string> = {
  empty: "Enter a link.",
  too_long: `Links can be at most ${MAX_EXTERNAL_URL_LENGTH} characters.`,
  invalid: "Enter a valid link, starting with https://.",
  not_https: "Only secure links starting with https:// are allowed.",
  credentials: "Links must not contain a username or password.",
  no_host: "Enter a valid link, starting with https://.",
};

/** Zod schema for forms and actions; the parsed value is the normalised href. */
export const safeExternalUrlSchema = z.string().transform((value, ctx) => {
  const result = parseSafeExternalUrl(value);
  if (!result.ok) {
    ctx.addIssue({ code: "custom", message: REJECTION_MESSAGES[result.reason] });
    return z.NEVER;
  }
  return result.href;
});

export const MAX_NEXT_PATH_LENGTH = 2048;

/**
 * Sanitises a `next` post-auth redirect target (Prompt 4.3). Only relative, same-origin paths
 * starting with a single `/` are accepted; protocol-relative URLs (`//evil`), backslashes (`/\evil`),
 * control characters, full URLs (`https://...`), and non-strings fall back to `fallback`.
 */
export function sanitizeNextPath(input: unknown, fallback = "/"): string {
  const normalizedFallback = isSafeRelativePath(fallback) ? normalizeRelativePath(fallback) : null;
  const safeFallback = normalizedFallback ?? "/";
  if (!isSafeRelativePath(input)) return safeFallback;
  return normalizeRelativePath(input) ?? safeFallback;
}

function isSafeRelativePath(input: unknown): input is string {
  if (typeof input !== "string") return false;
  const raw = input.trim();
  if (raw === "" || raw.length > MAX_NEXT_PATH_LENGTH) return false;
  // Reject ASCII control characters (tabs, CR/LF, NUL) and backslashes (browsers treat `\` as `/`).
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the security check
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return false;
  return raw.startsWith("/") && !raw.startsWith("//");
}

function normalizeRelativePath(input: string): string | null {
  const raw = input.trim();
  let parsed: URL;
  try {
    parsed = new URL(raw, "https://same-origin.invalid");
  } catch {
    return null;
  }
  if (parsed.origin !== "https://same-origin.invalid") return null;
  if (parsed.username !== "" || parsed.password !== "") return null;
  if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) return null;
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/** Known tracking query parameters (`utm_*`, click ids), stripped from stored links (PRIV-06). */
const EXACT_TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "msclkid",
  "yclid",
  "mkt_tok",
  "_hsenc",
  "_hsmi",
  "ref_src",
  "ref_url",
]);

export function isTrackingQueryParam(key: string): boolean {
  const lower = key.toLowerCase();
  return lower.startsWith("utm_") || EXACT_TRACKING_PARAMS.has(lower);
}
