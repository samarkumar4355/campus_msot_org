import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  InfoIcon,
  LinkIcon,
  MinusCircleIcon,
  XCircleIcon,
} from "./icons";

import type { ComponentType, ReactNode, SVGProps } from "react";

import { cn } from "@/lib/cn";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

export type StatusTone =
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "neutral"
  | "ready"
  | "almost"
  | "needs-work"
  | "state-ok"
  | "state-stale"
  | "state-failed"
  | "state-pending"
  | "state-not-linked";

/** Full class strings (Tailwind only generates classes it can see written out). */
export const STATUS_TONES: Record<
  StatusTone,
  { icon: Icon; classes: { fg: string; bg: string; border: string } }
> = {
  success: {
    icon: CheckCircleIcon,
    classes: { fg: "text-success-fg", bg: "bg-success-bg", border: "border-success-border" },
  },
  warning: {
    icon: AlertTriangleIcon,
    classes: { fg: "text-warning-fg", bg: "bg-warning-bg", border: "border-warning-border" },
  },
  danger: {
    icon: XCircleIcon,
    classes: { fg: "text-danger-fg", bg: "bg-danger-bg", border: "border-danger-border" },
  },
  info: {
    icon: InfoIcon,
    classes: { fg: "text-info-fg", bg: "bg-info-bg", border: "border-info-border" },
  },
  neutral: {
    icon: MinusCircleIcon,
    classes: { fg: "text-neutral-fg", bg: "bg-neutral-bg", border: "border-neutral-border" },
  },
  ready: {
    icon: CheckCircleIcon,
    classes: { fg: "text-ready-fg", bg: "bg-ready-bg", border: "border-ready-border" },
  },
  almost: {
    icon: ClockIcon,
    classes: { fg: "text-almost-fg", bg: "bg-almost-bg", border: "border-almost-border" },
  },
  "needs-work": {
    icon: AlertTriangleIcon,
    classes: {
      fg: "text-needs-work-fg",
      bg: "bg-needs-work-bg",
      border: "border-needs-work-border",
    },
  },
  "state-ok": {
    icon: CheckCircleIcon,
    classes: { fg: "text-state-ok-fg", bg: "bg-state-ok-bg", border: "border-state-ok-border" },
  },
  "state-stale": {
    icon: AlertTriangleIcon,
    classes: {
      fg: "text-state-stale-fg",
      bg: "bg-state-stale-bg",
      border: "border-state-stale-border",
    },
  },
  "state-failed": {
    icon: XCircleIcon,
    classes: {
      fg: "text-state-failed-fg",
      bg: "bg-state-failed-bg",
      border: "border-state-failed-border",
    },
  },
  "state-pending": {
    icon: ClockIcon,
    classes: {
      fg: "text-state-pending-fg",
      bg: "bg-state-pending-bg",
      border: "border-state-pending-border",
    },
  },
  "state-not-linked": {
    icon: LinkIcon,
    classes: {
      fg: "text-state-not-linked-fg",
      bg: "bg-state-not-linked-bg",
      border: "border-state-not-linked-border",
    },
  },
};

export interface StatusChipProps {
  tone: StatusTone;
  /** Required visible text: status is never conveyed by colour or icon alone (plan.md §15.3). */
  children: ReactNode;
  /** Override the tone's default icon. */
  icon?: Icon;
  size?: "sm" | "md";
  className?: string;
}

export function StatusChip({ tone, children, icon, size = "md", className }: StatusChipProps) {
  const config = STATUS_TONES[tone];
  const IconComponent = icon ?? config.icon;
  return (
    <span
      data-tone={tone}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border font-medium",
        size === "sm" ? "px-2 py-0.5 text-xs" : "px-2.5 py-0.5 text-sm",
        config.classes.fg,
        config.classes.bg,
        config.classes.border,
        className,
      )}
    >
      <IconComponent className={size === "sm" ? "size-3.5" : "size-4"} />
      <span className="truncate">{children}</span>
    </span>
  );
}
