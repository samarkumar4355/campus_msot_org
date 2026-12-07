"use client";

import { captureException } from "@sentry/browser";
import { useEffect } from "react";

import "./globals.css";

/**
 * Last-resort boundary for errors in the root layout (Next 16 `global-error.js`). It replaces the
 * root layout, so it renders its own <html> and <body> and depends on nothing but plain markup.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    captureException(error);
  }, [error]);
  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        <main className="mx-auto flex max-w-2xl flex-col gap-4 px-6 py-16" role="alert">
          <h1 className="text-3xl font-semibold">Something went wrong</h1>
          <p className="text-text-muted">Campus MSOT could not load. Please try again.</p>
          <button
            type="button"
            onClick={() => {
              retry();
            }}
            className="self-start rounded-control bg-primary-solid px-4 py-2 text-sm font-medium text-on-primary"
          >
            Try again
          </button>
          {digest ? (
            <p className="text-xs text-text-muted">
              Request ID: <code>{digest}</code>
            </p>
          ) : null}
        </main>
      </body>
    </html>
  );
}
