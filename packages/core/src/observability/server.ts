import * as Sentry from "@sentry/node";

import { createLogger, requestIdFor } from "../log";
import { PRIVATE_COLLECTION, scrubSentryEvent } from "./privacy";

import type { ServerEnv } from "@campus-msot/config/env";

export function initializeTelemetry(env: ServerEnv, component: "web" | "worker"): void {
  if (!env.SENTRY_DSN) return;
  const log = createLogger({ name: component });
  let terminating = false;
  const fatal = (error: unknown): void => {
    if (terminating) return;
    terminating = true;
    const requestId = requestIdFor();
    log.fatal({ event: "runtime.fatal", requestId }, "application terminated");
    reportError(error, requestId);
    void flushTelemetry().then(
      () => process.exit(1),
      () => process.exit(1),
    );
  };
  Sentry.init({
    dsn: env.SENTRY_DSN,
    release: env.SENTRY_RELEASE,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    defaultIntegrations: false,
    integrations: [
      {
        name: "PrivateFatalErrors",
        setup: (client) => {
          process.on("uncaughtException", fatal);
          process.on("unhandledRejection", fatal);
          client.on("close", () => {
            process.off("uncaughtException", fatal);
            process.off("unhandledRejection", fatal);
          });
        },
      },
    ],
    dataCollection: { ...PRIVATE_COLLECTION, httpBodies: [] },
    tracesSampleRate: 0,
    sendClientReports: false,
    beforeSend: scrubSentryEvent,
    beforeSendTransaction: () => null,
    beforeSendLog: () => null,
    beforeSendMetric: () => null,
    initialScope: { tags: { component } },
  });
}

export function reportError(error: unknown, requestId?: string): void {
  if (!Sentry.isInitialized()) return;
  Sentry.captureException(error, { tags: { ...(requestId ? { requestId } : {}) } });
}

export async function flushTelemetry(): Promise<void> {
  if (Sentry.isInitialized()) await Sentry.flush(2000);
}
