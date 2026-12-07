import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE_NAMES } from "@campus-msot/core/auth";
import { createLogger } from "@campus-msot/core/log";

import { legacyDestination } from "@/lib/legacy-routes";
import {
  buildLoginRedirectPath,
  isNoIndexPath,
  isPrivateZonePath,
  isReservedPracticePath,
} from "@/lib/routes";

const log = createLogger({ name: "web" });

function buildCspHeader(nonce: string, isDev: boolean, isHttps: boolean): string {
  // Scripts NEVER allow 'unsafe-inline'. Production relies strictly on per-request nonces +
  // 'strict-dynamic'; development adds 'unsafe-eval' for React server/client error stacks (Next 16
  // CSP guide).
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${isDev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' blob: data:${supabaseOrigin()}`,
    "font-src 'self'",
    `connect-src 'self'${sentryOrigin()}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isHttps ? ["upgrade-insecure-requests"] : []),
  ];
  return directives.join("; ");
}

/** Product images are served from Supabase Storage as short-lived signed URLs (ADR-0009). */
function supabaseOrigin(): string {
  if (!process.env.SUPABASE_URL) return "";
  try {
    return ` ${new URL(process.env.SUPABASE_URL).origin}`;
  } catch {
    return "";
  }
}

function sentryOrigin(): string {
  if (!process.env.SENTRY_DSN) return "";
  try {
    return ` ${new URL(process.env.SENTRY_DSN).origin}`;
  } catch {
    return "";
  }
}

function applySecurityHeaders(
  headers: Headers,
  options: {
    requestId: string;
    csp: string;
    isProd: boolean;
    noIndex: boolean;
  },
): void {
  headers.set("x-request-id", options.requestId);
  headers.set("Content-Security-Policy", options.csp);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), browsing-topics=()");
  headers.set("X-Frame-Options", "DENY");
  if (options.isProd) {
    headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  if (options.noIndex) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
    headers.set("Cache-Control", "private, no-store");
  }
}

/**
 * Next.js 16 network proxy (plan.md §8.2): handles ONLY coarse cookie redirects, reserved
 * practice redirects, request IDs, CSP nonces, and security/noindex headers. Real authorization
 * runs in Server Components, Server Actions, and Route Handlers via `@campus-msot/core/authz`.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isProd = process.env.NODE_ENV === "production";
  const isDev = process.env.NODE_ENV === "development";
  const isHttps =
    isProd &&
    (request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https");

  const requestId = crypto.randomUUID();
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCspHeader(nonce, isDev, isHttps);
  const noIndex = isNoIndexPath(pathname);

  log.info({ event: "http.request", requestId, method: request.method }, "request received");
  if (pathname === "/blogs-old" || pathname.startsWith("/blogs-old/")) {
    const response = new NextResponse("This page is no longer available.", { status: 410 });
    applySecurityHeaders(response.headers, { requestId, csp, isProd, noIndex: true });
    return response;
  }
  const legacy = legacyDestination(pathname);
  if (legacy) {
    const target = new URL(legacy, request.url);
    target.search = search;
    const response = NextResponse.redirect(target, { status: 308 });
    applySecurityHeaders(response.headers, {
      requestId,
      csp,
      isProd,
      noIndex: isPrivateZonePath(legacy),
    });
    return response;
  }

  // Reserved Interview Practice paths always redirect (307) publicly to /practice.
  if (isReservedPracticePath(pathname)) {
    const response = NextResponse.redirect(new URL("/practice", request.url), { status: 307 });
    applySecurityHeaders(response.headers, { requestId, csp, isProd, noIndex: false });
    return response;
  }

  // Coarse gate: unauthenticated private-zone requests redirect to /login?next=<safe path>.
  const hasSessionCookie = SESSION_COOKIE_NAMES.some((name) => request.cookies.has(name));
  if (isPrivateZonePath(pathname) && !hasSessionCookie) {
    const loginTarget = buildLoginRedirectPath(pathname, search);
    const response = NextResponse.redirect(new URL(loginTarget, request.url), { status: 307 });
    applySecurityHeaders(response.headers, { requestId, csp, isProd, noIndex: true });
    return response;
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("x-pathname", pathname);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  applySecurityHeaders(response.headers, { requestId, csp, isProd, noIndex });
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};
