"use client";

import * as Sentry from "@sentry/browser";
import { useEffect } from "react";

import { PRIVATE_COLLECTION, scrubSentryEvent } from "@campus-msot/core/observability/privacy";

interface TelemetryProps {
  readonly dsn?: string;
  readonly release?: string;
  readonly environment: string;
}

export function Telemetry({ dsn, release, environment }: TelemetryProps) {
  useEffect(() => {
    if (!dsn || Sentry.isInitialized()) return;
    Sentry.init({
      dsn,
      release,
      environment,
      defaultIntegrations: false,
      integrations: [Sentry.globalHandlersIntegration()],
      dataCollection: { ...PRIVATE_COLLECTION, httpBodies: [] },
      tracesSampleRate: 0,
      sendClientReports: false,
      beforeSend: scrubSentryEvent,
      beforeSendTransaction: () => null,
      beforeSendLog: () => null,
      beforeSendMetric: () => null,
    });
  }, [dsn, release, environment]);
  return null;
}
