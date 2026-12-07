"use client";
import { ErrorState } from "@/components/ui/error-state";

export default function WorkError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest =
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string"
      ? error.digest
      : "work-page";
  return <ErrorState title="We couldn't load your work" onRetry={retry} requestId={digest} />;
}
