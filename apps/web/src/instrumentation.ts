import type { Instrumentation } from "next";

/**
 * Runs once when a Next.js server instance starts, before it handles requests.
 * Validates server configuration so a misconfigured deployment fails fast, with an error that names
 * the variables involved but never prints their values.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { loadServerEnv } = await import("@campus-msot/config/env");
  const { initializeTelemetry } = await import("@campus-msot/core/observability");
  initializeTelemetry(loadServerEnv(), "web");
}

export const onRequestError: Instrumentation.onRequestError = async (error, request) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError, flushTelemetry } = await import("@campus-msot/core/observability");
  const { createLogger, requestIdFor } = await import("@campus-msot/core/log");
  const incoming = request.headers["x-request-id"];
  const requestId = requestIdFor(typeof incoming === "string" ? incoming : undefined);
  createLogger({ name: "web" }).error({ event: "request.failed", requestId }, "request failed");
  reportError(error, requestId);
  await flushTelemetry();
};
