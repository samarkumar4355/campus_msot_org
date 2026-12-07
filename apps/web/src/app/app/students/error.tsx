"use client";

import { ErrorState } from "@/components/ui/error-state";

export default function StudentDirectoryError({
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  return (
    <ErrorState
      title="Could not load student directory"
      description="Something went wrong while loading students. Please try again."
      onRetry={reset}
    />
  );
}
