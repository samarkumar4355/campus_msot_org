import { sanitizeNextPath } from "@campus-msot/core/url";

export const PUBLIC_ROUTES = [
  "/",
  "/practice",
  "/practice/questions",
  "/practice/roadmaps",
  "/events",
  "/blogs",
  "/campus-blogs",
  "/campuses",
  "/about",
  "/help",
  "/privacy",
  "/terms",
  "/activate",
  "/activate/verify",
  "/login",
  "/forgot-password",
  "/reset-password",
  "/set-password",
  "/mfa/setup",
  "/mfa/verify",
  "/reauth",
  "/staff/accept",
] as const;

/**
 * Reserved paths for Interview Practice surfaces that are not implemented yet.
 * The catalogue, track/topic outlines, and question/roadmap index previews render directly; paths
 * listed below redirect (307) to `/practice`.
 */
export const RESERVED_PRACTICE_ROUTES = [
  "/ide",
  "/ide/*",
  "/mock-tests*",
  "/contests*",
  "/learn*",
] as const;

export const PRIVATE_ZONE_PREFIXES = ["/app", "/admin", "/hq"] as const;

export function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isReservedPracticePath(pathname: string): boolean {
  if (pathname === "/ide" || pathname.startsWith("/ide/")) return true;
  if (pathname.startsWith("/mock-tests")) return true;
  if (pathname.startsWith("/contests")) return true;
  if (pathname.startsWith("/learn")) return true;
  return false;
}

export function isPrivateZonePath(pathname: string): boolean {
  return PRIVATE_ZONE_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
}

export function isNoIndexPath(pathname: string): boolean {
  if (isPrivateZonePath(pathname)) return true;
  return pathname === "/api" || pathname.startsWith("/api/");
}

/**
 * Build `/login?next=<safe path>` for proxy redirects. Uses `sanitizeNextPath` so protocol-relative
 * (`//evil.example`), backslash, control-char, or external `next` targets fall back safely to `/`.
 */
export function buildLoginRedirectPath(pathname: string, search = ""): string {
  const candidate = `${pathname}${search}`;
  const safeNext = sanitizeNextPath(candidate, "/");
  return `/login?next=${encodeURIComponent(safeNext)}`;
}

export type ZoneHome = "/hq" | "/admin" | "/app";

/**
 * Default landing zone after sign-in when no explicit safe `next` was requested (Phase 5 A5):
 * Super Admin → `/hq`; any campus admin grant (including President/VP) → `/admin`; otherwise the
 * member portal `/app`, whose server guard decides what the viewer may see.
 */
export function zoneHomeForRoles(roles: readonly string[]): ZoneHome {
  if (roles.includes("super_admin")) return "/hq";
  if (roles.includes("campus_admin")) return "/admin";
  return "/app";
}
