/**
 * `next dev` compiles each route on its first request, and a compile can reload pages that are
 * already open. Requesting every dev-server route once, one at a time, before the parallel tests
 * start keeps them from racing the compiler. Runs after the web servers are up.
 */
const DEV_URL = `http://localhost:${process.env.E2E_PORT ?? 3100}`;
const ROUTES = [
  "/",
  "/login",
  "/forgot-password",
  "/reset-password",
  "/set-password",
  "/mfa/setup",
  "/mfa/verify",
  "/reauth",
  "/staff/accept",
  "/activate",
  "/activate/verify",
  "/dev/components",
  "/dev/shells",
  "/dev/shells/public",
  "/dev/shells/member",
  "/dev/shells/admin",
  "/dev/shells/hq",
  "/this-route-does-not-exist",
];

/**
 * Private-zone routes. The proxy redirects requests without a session cookie before the page is
 * compiled, so these are requested with a placeholder cookie: the proxy only checks that a cookie is
 * present, the page compiles, and the server guard then redirects (the placeholder is no session).
 */
const PRIVATE_ROUTES = [
  "/app",
  "/app/onboarding",
  "/app/me/profile",
  "/app/me/settings",
  "/app/students",
  "/app/students/warmup-slug",
  "/app/open-source",
  "/app/programming/leetcode",
  "/admin",
  "/admin/students",
  "/admin/students/new",
  "/admin/rankings/leetcode",
  "/hq",
  "/hq/campuses",
  "/hq/campuses/ghaziabad",
  "/hq/admins",
  "/hq/students",
  "/hq/students/new",
  "/hq/rankings/leetcode",
];

export default async function globalSetup(): Promise<void> {
  for (const route of ROUTES) {
    await fetch(`${DEV_URL}${route}`, { signal: AbortSignal.timeout(120_000) }).catch(
      () => undefined,
    );
  }
  for (const route of PRIVATE_ROUTES) {
    await fetch(`${DEV_URL}${route}`, {
      headers: { cookie: "msot.session_token=e2e-warmup-placeholder" },
      redirect: "manual",
      signal: AbortSignal.timeout(120_000),
    }).catch(() => undefined);
  }
}
