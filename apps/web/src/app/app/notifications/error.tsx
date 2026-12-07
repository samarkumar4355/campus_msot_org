"use client";
import { ErrorState } from "@/components/ui/error-state";

export default function NotificationError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorState title="We could not load notifications" onRetry={retry} requestId="notifications" />
  );
}
