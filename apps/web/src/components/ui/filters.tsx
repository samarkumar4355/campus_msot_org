"use client";

import { useId, useState, type ReactNode } from "react";

import { Button } from "./button";
import { ChevronDownIcon, FilterIcon, XIcon } from "./icons";
import { DialogClose, Drawer } from "./modal";

import { cn } from "@/lib/cn";

/**
 * Filters (plan.md §15.2): a collapsible panel from 640 px (FilterBar) and a bottom-sheet drawer on
 * mobile (FilterDrawer). Both show the applied filters as removable chips with "Clear all". The
 * filter controls themselves (Select, Input …) are passed as children and update the ListQuery.
 */

export interface AppliedFilter {
  /** Stable key, e.g. "campus" or "status:active". */
  key: string;
  /** Visible text, e.g. "Campus: Bangalore". */
  label: string;
  onRemove: () => void;
}

export function AppliedFilterChips({
  filters,
  onClearAll,
  className,
}: {
  filters: readonly AppliedFilter[];
  onClearAll: () => void;
  className?: string;
}) {
  if (filters.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <span className="sr-only">Applied filters:</span>
      <ul className="flex flex-wrap gap-2">
        {filters.map((filter) => (
          <li key={filter.key}>
            <button
              type="button"
              onClick={filter.onRemove}
              aria-label={`Remove filter ${filter.label}`}
              className="inline-flex items-center gap-1 rounded-full border border-border-strong bg-surface px-2.5 py-0.5 text-sm text-foreground hover:bg-surface-sunken"
            >
              {filter.label}
              <XIcon className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <Button variant="ghost" size="sm" onClick={onClearAll}>
        Clear all
      </Button>
    </div>
  );
}

export interface FilterPanelProps {
  children: ReactNode;
  applied: readonly AppliedFilter[];
  onClearAll: () => void;
  title?: string;
  className?: string;
}

/** Desktop/tablet panel (hidden below 640 px). A disclosure button collapses it. */
export function FilterBar({
  children,
  applied,
  onClearAll,
  title = "Filters",
  defaultOpen = true,
  className,
}: FilterPanelProps & { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const regionId = useId();
  return (
    <section
      aria-label={title}
      className={cn(
        "hidden flex-col gap-3 rounded-card border border-border-subtle p-3 sm:flex",
        className,
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => {
          setOpen((v) => !v);
        }}
        className="inline-flex items-center gap-2 self-start text-sm font-semibold"
      >
        <FilterIcon />
        {title}
        {applied.length > 0 ? (
          <>
            {" "}
            <span className="text-text-muted">({applied.length} applied)</span>
          </>
        ) : null}
        <ChevronDownIcon className={cn("motion-safe:transition-transform", open && "rotate-180")} />
      </button>
      <div id={regionId} hidden={!open} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {children}
      </div>
      <AppliedFilterChips filters={applied} onClearAll={onClearAll} />
    </section>
  );
}

/** Mobile bottom sheet (hidden from 640 px), with the applied-filter chip row outside and inside. */
export function FilterDrawer({
  children,
  applied,
  onClearAll,
  title = "Filters",
  className,
}: FilterPanelProps) {
  return (
    <div className={cn("flex flex-col gap-2 sm:hidden", className)}>
      <Drawer
        side="bottom"
        title={title}
        trigger={
          <Button variant="secondary" className="self-start">
            <FilterIcon />
            {title}
            {applied.length > 0 ? ` (${applied.length})` : null}
          </Button>
        }
        footer={
          <>
            {applied.length > 0 ? (
              <Button variant="ghost" onClick={onClearAll}>
                Clear all
              </Button>
            ) : null}
            <DialogClose asChild>
              <Button>Show results</Button>
            </DialogClose>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {children}
          <AppliedFilterChips filters={applied} onClearAll={onClearAll} />
        </div>
      </Drawer>
      <AppliedFilterChips filters={applied} onClearAll={onClearAll} />
    </div>
  );
}
