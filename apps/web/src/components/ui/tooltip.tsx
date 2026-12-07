"use client";

import * as TooltipPrimitive from "@radix-ui/react-tooltip";

import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * Supplementary text on hover and keyboard focus (Radix Tooltip; Escape dismisses). Never put
 * essential information only in a tooltip: touch users cannot hover. The child must be focusable.
 */
export function Tooltip({
  content,
  children,
  side = "top",
  delayDuration = 300,
  className,
}: {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  delayDuration?: number;
  className?: string;
}) {
  return (
    <TooltipPrimitive.Provider delayDuration={delayDuration}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            sideOffset={6}
            className={cn(
              "z-50 max-w-xs rounded-control bg-foreground px-2.5 py-1.5 text-xs text-background shadow-overlay",
              className,
            )}
          >
            {content}
            <TooltipPrimitive.Arrow className="fill-foreground" />
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
