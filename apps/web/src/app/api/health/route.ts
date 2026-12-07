import packageJson from "../../../../package.json";

/**
 * Liveness check. Reports only that the process is serving requests, the app version and the
 * server time. It must never include configuration, environment values or dependency state
 * (database readiness belongs in /api/ready, plan.md §18.2).
 */
export function GET(): Response {
  return Response.json(
    { status: "ok", version: packageJson.version, time: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
