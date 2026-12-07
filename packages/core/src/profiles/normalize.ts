/**
 * Profile link and platform-handle normalisers (plan.md §11.2, PROF-03, AC-PROF-06).
 *
 * Every field accepts either a profile URL or a bare handle and returns the handle as entered
 * (`handle`), its case-folded form (`handleNormalized`, the uniqueness key) and the canonical
 * profile URL. Pure and dependency-light (no DB, no network), so the onboarding and Edit Profile
 * forms can use the same code for live feedback. The server never fetches these URLs (§10.5 SSRF).
 */
import { isTrackingQueryParam, MAX_EXTERNAL_URL_LENGTH, parseSafeExternalUrl } from "../url";

/** Platforms with a handle normaliser. `linkedin` is stored on `student_profile`, not `external_account`. */
export const PROFILE_HANDLE_PLATFORMS = [
  "github",
  "linkedin",
  "leetcode",
  "codeforces",
  "codechef",
  "gfg",
  "hackerrank",
] as const;
export type ProfileHandlePlatform = (typeof PROFILE_HANDLE_PLATFORMS)[number];

/** Platforms stored as `external_account` rows (plan.md §9.5 `external_platform`). */
export const EXTERNAL_ACCOUNT_PLATFORMS = [
  "github",
  "leetcode",
  "codeforces",
  "codechef",
  "gfg",
  "hackerrank",
] as const;
export type ExternalAccountPlatform = (typeof EXTERNAL_ACCOUNT_PLATFORMS)[number];

export function isExternalAccountPlatform(
  platform: ProfileHandlePlatform,
): platform is ExternalAccountPlatform {
  return (EXTERNAL_ACCOUNT_PLATFORMS as readonly string[]).includes(platform);
}

export const PLATFORM_LABELS: Readonly<Record<ProfileHandlePlatform, string>> = {
  github: "GitHub",
  linkedin: "LinkedIn",
  leetcode: "LeetCode",
  codeforces: "Codeforces",
  codechef: "CodeChef",
  gfg: "GeeksforGeeks",
  hackerrank: "HackerRank",
};

export interface NormalizedHandle {
  readonly platform: ProfileHandlePlatform;
  /** The handle with the case the student typed (shown in the UI). */
  readonly handle: string;
  /** Case-folded handle: the uniqueness key (`external_account.handle_normalized`). */
  readonly handleNormalized: string;
  /** Canonical `https://` profile URL. */
  readonly url: string;
}

export type NormalizeErrorCode =
  "empty" | "too_long" | "invalid_url" | "wrong_platform" | "wrong_path" | "invalid_handle";

export interface NormalizeError {
  readonly code: NormalizeErrorCode;
  readonly message: string;
}

export type NormalizeResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: NormalizeError };

const MAX_INPUT_LENGTH = 300;

interface PlatformRule {
  readonly label: string;
  /** Hosts that belong to this platform (lower-case, exact match). */
  readonly hosts: (host: string) => boolean;
  /** Pull the handle out of the URL path segments, or explain why the path is wrong. */
  readonly handleFromPath: (segments: readonly string[]) => string | NormalizeError;
  readonly handlePattern: RegExp;
  readonly handleRule: string;
  readonly fold: (handle: string) => string;
  readonly canonicalUrl: (handle: string) => string;
  /** Example shown in messages. */
  readonly example: string;
  readonly acceptsAt: boolean;
}

const lower = (s: string) => s.toLowerCase();

function exactHosts(...hosts: string[]): (host: string) => boolean {
  const set = new Set(hosts);
  return (host) => set.has(host);
}

function wrongPath(label: string, example: string): NormalizeError {
  return {
    code: "wrong_path",
    message: `That ${label} link is not a profile link. Use ${example}, or enter just your username.`,
  };
}

// First path segments that are site pages, not usernames, on hosts whose profile URL is `/<handle>`.
const GITHUB_RESERVED = new Set([
  "about",
  "apps",
  "collections",
  "contact",
  "customer-stories",
  "enterprise",
  "events",
  "explore",
  "features",
  "issues",
  "login",
  "logout",
  "marketplace",
  "new",
  "notifications",
  "orgs",
  "organizations",
  "pricing",
  "pulls",
  "search",
  "security",
  "settings",
  "signup",
  "sponsors",
  "team",
  "topics",
  "trending",
]);
const LEETCODE_RESERVED = new Set([
  "accounts",
  "assessment",
  "company",
  "contest",
  "discuss",
  "explore",
  "interview",
  "list",
  "problems",
  "problemset",
  "progress",
  "store",
  "studyplan",
  "subscribe",
  "tag",
  "u",
]);
const HACKERRANK_RESERVED = new Set([
  "auth",
  "blog",
  "certify",
  "challenges",
  "contests",
  "dashboard",
  "domains",
  "interview",
  "jobs",
  "leaderboard",
  "login",
  "products",
  "profile",
  "settings",
  "signup",
  "skills-verification",
  "work",
]);

const RULES: Readonly<Record<ProfileHandlePlatform, PlatformRule>> = {
  github: {
    label: "GitHub",
    hosts: exactHosts("github.com", "www.github.com"),
    handleFromPath: (seg) => {
      const [first, ...rest] = seg;
      if (!first || rest.length > 0 || GITHUB_RESERVED.has(first.toLowerCase())) {
        return wrongPath("GitHub", "github.com/<username>");
      }
      return first;
    },
    // 1–39 characters, alphanumeric or `-`, no leading/trailing `-`, no `--`.
    handlePattern: /^(?=.{1,39}$)[A-Za-z0-9](?:-?[A-Za-z0-9])*$/,
    handleRule:
      "1–39 letters, digits or single hyphens, not starting or ending with a hyphen (e.g. octo-cat)",
    fold: lower,
    canonicalUrl: (h) => `https://github.com/${h}`,
    example: "github.com/<username>",
    acceptsAt: true,
  },
  linkedin: {
    label: "LinkedIn",
    // `www.`, bare, mobile and two-letter country subdomains (e.g. in.linkedin.com).
    hosts: (host) => /^(?:(?:www|m|[a-z]{2})\.)?linkedin\.com$/.test(host),
    handleFromPath: (seg) => {
      const [first, slug, ...rest] = seg;
      if (first?.toLowerCase() !== "in" || !slug || rest.length > 0) {
        return {
          code: "wrong_path",
          message:
            "Use your personal LinkedIn profile link (linkedin.com/in/<your-name>). Company, school and post links are not accepted.",
        };
      }
      return slug;
    },
    handlePattern: /^[A-Za-z0-9-]{3,100}$/,
    handleRule: "3–100 letters, digits or hyphens",
    fold: lower,
    canonicalUrl: (h) => `https://www.linkedin.com/in/${h}`,
    example: "linkedin.com/in/<your-name>",
    acceptsAt: false,
  },
  leetcode: {
    label: "LeetCode",
    hosts: exactHosts("leetcode.com", "www.leetcode.com"),
    handleFromPath: (seg) => {
      const [first, second, ...rest] = seg;
      if (first?.toLowerCase() === "u" && second && rest.length === 0) return second;
      if (first && !second && !LEETCODE_RESERVED.has(first.toLowerCase())) return first;
      return wrongPath("LeetCode", "leetcode.com/u/<username>");
    },
    handlePattern: /^[A-Za-z0-9_-]{1,40}$/,
    handleRule: "1–40 letters, digits, underscores or hyphens",
    fold: lower,
    canonicalUrl: (h) => `https://leetcode.com/u/${h}/`,
    example: "leetcode.com/u/<username>",
    acceptsAt: true,
  },
  codeforces: {
    label: "Codeforces",
    hosts: exactHosts("codeforces.com", "www.codeforces.com", "m1.codeforces.com"),
    handleFromPath: (seg) => {
      const [first, handle, ...rest] = seg;
      if (first?.toLowerCase() !== "profile" || !handle || rest.length > 0) {
        return wrongPath("Codeforces", "codeforces.com/profile/<handle>");
      }
      return handle;
    },
    handlePattern: /^[A-Za-z0-9_.-]{3,24}$/,
    handleRule: "3–24 letters, digits, underscores, dots or hyphens",
    fold: lower,
    canonicalUrl: (h) => `https://codeforces.com/profile/${h}`,
    example: "codeforces.com/profile/<handle>",
    acceptsAt: true,
  },
  codechef: {
    label: "CodeChef",
    hosts: exactHosts("codechef.com", "www.codechef.com"),
    handleFromPath: (seg) => {
      const [first, handle, ...rest] = seg;
      if (first?.toLowerCase() !== "users" || !handle || rest.length > 0) {
        return wrongPath("CodeChef", "codechef.com/users/<username>");
      }
      return handle;
    },
    // CodeChef usernames are lower-case; input is folded before the pattern check.
    handlePattern: /^[a-z0-9_]{1,40}$/,
    handleRule: "1–40 lower-case letters, digits or underscores",
    fold: lower,
    canonicalUrl: (h) => `https://www.codechef.com/users/${h}`,
    example: "codechef.com/users/<username>",
    acceptsAt: true,
  },
  gfg: {
    label: "GeeksforGeeks",
    hosts: exactHosts("geeksforgeeks.org", "www.geeksforgeeks.org", "auth.geeksforgeeks.org"),
    handleFromPath: (seg) => {
      const [first, handle, ...rest] = seg;
      // Profile pages may carry one tab segment, e.g. `/user/<h>/practice/`.
      if (first?.toLowerCase() !== "user" || !handle || rest.length > 1) {
        return wrongPath("GeeksforGeeks", "geeksforgeeks.org/user/<username>");
      }
      return handle;
    },
    handlePattern: /^[A-Za-z0-9_.-]{1,50}$/,
    handleRule: "1–50 letters, digits, underscores, dots or hyphens",
    fold: lower,
    canonicalUrl: (h) => `https://www.geeksforgeeks.org/user/${h}/`,
    example: "geeksforgeeks.org/user/<username>",
    acceptsAt: true,
  },
  hackerrank: {
    label: "HackerRank",
    hosts: exactHosts("hackerrank.com", "www.hackerrank.com"),
    handleFromPath: (seg) => {
      const [first, second, ...rest] = seg;
      if (first?.toLowerCase() === "profile" && second && rest.length === 0) return second;
      if (first && !second && !HACKERRANK_RESERVED.has(first.toLowerCase())) return first;
      return wrongPath("HackerRank", "hackerrank.com/profile/<username>");
    },
    handlePattern: /^[A-Za-z0-9_.-]{1,50}$/,
    handleRule: "1–50 letters, digits, underscores, dots or hyphens",
    fold: lower,
    canonicalUrl: (h) => `https://www.hackerrank.com/profile/${h}`,
    example: "hackerrank.com/profile/<username>",
    acceptsAt: true,
  },
};

/** Hosts of every platform plus a few common look-alikes, for "that is a X link" messages. */
const OTHER_KNOWN_HOSTS: ReadonlyArray<readonly [(host: string) => boolean, string]> = [
  [exactHosts("leetcode.cn"), "LeetCode China"],
  [exactHosts("gitlab.com", "www.gitlab.com"), "GitLab"],
  [exactHosts("bitbucket.org", "www.bitbucket.org"), "Bitbucket"],
];

function platformNameForHost(host: string): string | null {
  for (const platform of PROFILE_HANDLE_PLATFORMS) {
    if (RULES[platform].hosts(host)) return RULES[platform].label;
  }
  for (const [match, name] of OTHER_KNOWN_HOSTS) if (match(host)) return name;
  return null;
}

/** Does a scheme-less input look like `host/...` (rather than a bare handle that contains a dot)? */
function looksLikeUrl(input: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:/i.test(input)) return true;
  if (input.includes("/")) return true;
  const host = input.toLowerCase().replace(/^www\./, "");
  return platformNameForHost(host) !== null || platformNameForHost(`www.${host}`) !== null;
}

function parseLooseUrl(input: string): URL | null {
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : `https://${input}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  // `http:` is upgraded (the canonical URL is always https); any other scheme is refused.
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username !== "" || url.password !== "") return null;
  if (url.hostname === "") return null;
  return url;
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Normalise a handle or profile URL for `platform` (plan.md §11.2). Wrong-platform URLs are
 * rejected with a message naming the platform that was pasted.
 */
export function normalizePlatformHandle(
  platform: ProfileHandlePlatform,
  input: string,
): NormalizeResult<NormalizedHandle> {
  const rule = RULES[platform];
  const raw = input.trim();
  if (raw === "") {
    return {
      ok: false,
      error: { code: "empty", message: `Enter your ${rule.label} username or profile link.` },
    };
  }
  if (raw.length > MAX_INPUT_LENGTH) {
    return {
      ok: false,
      error: {
        code: "too_long",
        message: `That is too long for a ${rule.label} username or link.`,
      },
    };
  }
  // eslint-disable-next-line no-control-regex -- control characters are never part of a handle or URL
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) {
    return {
      ok: false,
      error: {
        code: "invalid_handle",
        message: `Remove spaces from your ${rule.label} username or link.`,
      },
    };
  }

  let candidate: string;
  if (looksLikeUrl(raw)) {
    const url = parseLooseUrl(raw);
    if (!url) {
      return {
        ok: false,
        error: {
          code: "invalid_url",
          message: `Enter a valid ${rule.label} link (${rule.example}) or just your username.`,
        },
      };
    }
    const host = url.hostname.toLowerCase();
    if (!rule.hosts(host)) {
      const other = platformNameForHost(host);
      return {
        ok: false,
        error: {
          code: "wrong_platform",
          message: other
            ? `That is a ${other} link. Enter your ${rule.label} profile (${rule.example}) or username.`
            : `That is not a ${rule.label} link. Enter your ${rule.label} profile (${rule.example}) or username.`,
        },
      };
    }
    const segments = url.pathname.split("/").filter(Boolean).map(safeDecode);
    const extracted = rule.handleFromPath(segments);
    if (typeof extracted !== "string") return { ok: false, error: extracted };
    candidate = extracted;
  } else {
    candidate = rule.acceptsAt && raw.startsWith("@") ? raw.slice(1) : raw;
  }

  const handle = platform === "codechef" ? candidate.toLowerCase() : candidate;
  if (!rule.handlePattern.test(handle)) {
    return {
      ok: false,
      error: {
        code: "invalid_handle",
        message: `"${candidate}" is not a valid ${rule.label} username. Use ${rule.handleRule}.`,
      },
    };
  }

  return {
    ok: true,
    value: {
      platform,
      handle,
      handleNormalized: rule.fold(handle),
      url: rule.canonicalUrl(handle),
    },
  };
}

// ── Resume, portfolio and other links ────────────────────────────────────────────────────────

/** Hosts the UI suggests for resume share links (plan.md §11.2); others warn but are allowed. */
const SUGGESTED_RESUME_HOSTS: ReadonlyArray<(host: string) => boolean> = [
  exactHosts("drive.google.com", "docs.google.com"),
  exactHosts("onedrive.live.com", "1drv.ms"),
  (host) => host.endsWith(".sharepoint.com"),
  exactHosts("dropbox.com", "www.dropbox.com", "dl.dropboxusercontent.com"),
];

export interface NormalizedLink {
  /** Cleaned `https://` URL (tracking parameters removed), stored as entered otherwise. */
  readonly url: string;
  readonly host: string;
  /** Non-blocking advice, e.g. a resume link outside the suggested hosts. */
  readonly warning: string | null;
}

const LINK_MESSAGES: Readonly<Record<string, string>> = {
  empty: "Enter a link.",
  too_long: `Links can be at most ${MAX_EXTERNAL_URL_LENGTH} characters.`,
  not_https: "Only secure links starting with https:// are allowed.",
  credentials: "Links must not contain a username or password.",
};

function normalizeHttpsLink(input: string, what: string): NormalizeResult<NormalizedLink> {
  const raw = input.trim();
  if (raw === "") {
    return { ok: false, error: { code: "empty", message: `Enter your ${what} link.` } };
  }
  const result = parseSafeExternalUrl(raw);
  if (!result.ok) {
    return {
      ok: false,
      error: {
        code: result.reason === "too_long" ? "too_long" : "invalid_url",
        message: `Your ${what} link is not valid. ${LINK_MESSAGES[result.reason] ?? "Enter a valid link, starting with https://."}`,
      },
    };
  }
  const cleaned = new URL(result.href);
  for (const key of [...cleaned.searchParams.keys()]) {
    if (isTrackingQueryParam(key)) cleaned.searchParams.delete(key);
  }
  if (cleaned.href.length > MAX_EXTERNAL_URL_LENGTH) {
    return {
      ok: false,
      error: { code: "too_long", message: `Your ${what} link is too long.` },
    };
  }
  return { ok: true, value: { url: cleaned.href, host: cleaned.hostname, warning: null } };
}

/**
 * Resume URL (plan.md §11.2): any `https://` link, tracking parameters stripped. A host outside
 * Google Drive, OneDrive or Dropbox produces a warning but is accepted. Never fetched.
 */
export function normalizeResumeUrl(input: string): NormalizeResult<NormalizedLink> {
  const result = normalizeHttpsLink(input, "resume");
  if (!result.ok) return result;
  const host = result.value.host.toLowerCase();
  const suggested = SUGGESTED_RESUME_HOSTS.some((match) => match(host));
  return {
    ok: true,
    value: {
      ...result.value,
      warning: suggested
        ? null
        : "This link is not from Google Drive, OneDrive or Dropbox. Check that it opens without signing in.",
    },
  };
}

/** Portfolio and "other" links (plan.md §11.2): any `https://` link, as entered. */
export function normalizeProfileLink(input: string): NormalizeResult<NormalizedLink> {
  return normalizeHttpsLink(input, "portfolio");
}

// ── Phone ────────────────────────────────────────────────────────────────────────────────────

const E164_RE = /^\+[1-9]\d{6,14}$/;
const INDIAN_MOBILE_RE = /^[6-9]\d{9}$/;

/** E.164, or a 10-digit Indian mobile number (stored as `+91…`), plan.md §14.1.2. */
export function normalizePhone(
  raw: string,
):
  { readonly ok: true; readonly value: string } | { readonly ok: false; readonly message: string } {
  const compact = raw.replace(/[\s()-]/g, "");
  if (INDIAN_MOBILE_RE.test(compact)) return { ok: true, value: `+91${compact}` };
  if (E164_RE.test(compact)) return { ok: true, value: compact };
  return {
    ok: false,
    message:
      "Enter a valid E.164 phone number (e.g. +919876543210) or a 10-digit Indian mobile number.",
  };
}
