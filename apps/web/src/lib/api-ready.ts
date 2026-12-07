import { databaseReady } from "@campus-msot/core/health";
import { createLogger, requestIdFor } from "@campus-msot/core/log";

const log = createLogger({ name: "readiness" });

export async function handleReadiness(
  request: Request,
  probe?: () => Promise<unknown>,
): Promise<Response> {
  const requestId = requestIdFor(request.headers.get("x-request-id"));
  const ready = await databaseReady(probe);
  if (!ready) log.warn({ event: "readiness.failed", requestId }, "database unavailable");
  return Response.json(
    { status: ready ? "ready" : "unavailable" },
    {
      status: ready ? 200 : 503,
      headers: {
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "x-request-id": requestId,
      },
    },
  );
}
