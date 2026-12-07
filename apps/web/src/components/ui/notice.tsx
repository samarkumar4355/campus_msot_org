import { AlertTriangleIcon, CheckCircleIcon, InfoIcon } from "./icons";

import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

const TONES = {
  success: { box: "border-success-border bg-success-bg text-success-fg", Icon: CheckCircleIcon },
  info: { box: "border-info-border bg-info-bg text-info-fg", Icon: InfoIcon },
  warning: { box: "border-warning-border bg-warning-bg text-warning-fg", Icon: AlertTriangleIcon },
} as const;

/** An inline status message (e.g. "Campus saved."), announced politely; not colour-only. */
export function Notice({
  tone = "success",
  children,
  className,
}: {
  tone?: keyof typeof TONES;
  children: ReactNode;
  className?: string;
}) {
  const { box, Icon } = TONES[tone];
  return (
    <div
      role="status"
      className={cn("flex items-start gap-2 rounded-control border p-3 text-sm", box, className)}
    >
      <Icon className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}
