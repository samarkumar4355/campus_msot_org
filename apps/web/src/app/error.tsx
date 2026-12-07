"use client";

import { captureException } from "@sentry/browser";
import { useEffect } from "react";

import { ErrorState } from "@/components/ui/error-state";

/**
 * Route error boundary (Next 16 `error.js`: receives `error` and `retry`). Server errors arrive with
 * a generic message and a `digest`, shown as the request ID so support can match server logs. The
 * raw message is never shown.
 */
export default function RouteError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    captureException(error);
  }, [error]);
  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;
  return (
    <main id="main-content" className="mx-auto w-full max-w-2xl px-4 py-16">
      <ErrorState
        title="Something went wrong"
        description="This page could not be loaded. Please try again."
        onRetry={retry}
        requestId={digest}
      />
    </main>
  );
}
