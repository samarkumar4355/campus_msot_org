"use client";

import { Button } from "./button";
import { RefreshIcon, XCircleIcon } from "./icons";

import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export interface ErrorStateProps {
  title?: string;
  description?: ReactNode;
  /** Shows a retry button when given (plan.md §15.4). */
  onRetry?: () => void;
  retryLabel?: string;
  /** Correlates the report with server logs; shown so users can quote it to support. */
  requestId?: string;
  className?: string;
}

export function ErrorState({
  title = "We couldn't load this",
  description = "Something went wrong on our side. Please try again.",
  onRetry,
  retryLabel = "Try again",
  requestId,
  className,
}: ErrorStateProps) {
  return (
    <section
      role="alert"
      className={cn(
        "flex flex-col items-center gap-3 rounded-card border border-danger-border bg-danger-bg p-8 text-center",
        className,
      )}
    >
      <XCircleIcon className="size-8 text-danger-fg" />
      <h2 className="text-xl font-semibold text-danger-fg">{title}</h2>
      {description ? <p className="max-w-prose text-sm text-danger-fg">{description}</p> : null}
      {onRetry ? (
        <Button variant="secondary" onClick={onRetry}>
          <RefreshIcon />
          {retryLabel}
        </Button>
      ) : null}
      {requestId ? (
        <p className="text-xs text-danger-fg">
          Request ID: <code className="font-mono select-all">{requestId}</code>
        </p>
      ) : null}
    </section>
  );
}
