"use client";

import * as TabsPrimitive from "@radix-ui/react-tabs";

import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

/**
 * Radix Tabs (WAI-ARIA tabs pattern): Tab moves into the tab list and then to the panel; arrow keys
 * move between tabs; Home/End jump. The selected tab is marked by weight and an underline, not
 * colour alone.
 */
export const Tabs = TabsPrimitive.Root;

export function TabsList({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.List> & { "aria-label": string }) {
  return (
    <TabsPrimitive.List
      className={cn("flex gap-1 overflow-x-auto border-b border-border-subtle", className)}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium whitespace-nowrap text-text-muted hover:text-foreground",
        "data-[state=active]:border-accent-text data-[state=active]:font-semibold data-[state=active]:text-foreground",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("pt-4", className)} {...props} />;
}
