import { InboxIcon, LockIcon } from "./icons";

import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * Data-view states (plan.md §15.4): StatTile, EmptyState, PermissionDenied, Skeleton.
 * ErrorState needs a click handler and lives in error-state.tsx (client).
 */

const numberFormat = new Intl.NumberFormat("en-IN");

export interface StatTileProps {
  label: string;
  /** `null` means the source has no value: shown as "Not available", never as 0 (plan.md §12.6). */
  value: number | string | null;
  unit?: string;
  description?: ReactNode;
  /** Slot for a DataStateBadge or link. */
  footer?: ReactNode;
  className?: string;
}

export function StatTile({ label, value, unit, description, footer, className }: StatTileProps) {
  const missing = value === null;
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-card border border-border-subtle bg-card-bg p-4",
        className,
      )}
    >
      <p className="text-sm font-medium text-text-muted">{label}</p>
      <p className="flex items-baseline gap-1">
        {missing ? (
          <span className="text-xl font-medium text-text-muted">Not available</span>
        ) : (
          <>
            <data
              value={String(value)}
              className="text-3xl font-semibold text-foreground tabular-nums"
            >
              {typeof value === "number" ? numberFormat.format(value) : value}
            </data>
            {unit ? <span className="text-sm text-text-muted">{unit}</span> : null}
          </>
        )}
      </p>
      {description ? <p className="text-sm text-text-muted">{description}</p> : null}
      {footer ? <div className="mt-1">{footer}</div> : null}
    </div>
  );
}

export interface EmptyStateProps {
  /** Why it is empty, e.g. "No verified projects yet". */
  title: string;
  description?: ReactNode;
  /** The next step, e.g. a "Submit your first project" link. Pass null only when there is none. */
  action: ReactNode;
  icon?: ReactNode;
  className?: string;
}

export function EmptyState({ title, description, action, icon, className }: EmptyStateProps) {
  return (
    <section
      aria-label={title}
      className={cn(
        "flex flex-col items-center gap-3 rounded-card border border-dashed border-border-strong p-8 text-center",
        className,
      )}
    >
      <span className="text-text-muted">{icon ?? <InboxIcon className="size-8" />}</span>
      <h2 className="text-xl font-semibold text-foreground">{title}</h2>
      {description ? <p className="max-w-prose text-sm text-text-muted">{description}</p> : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </section>
  );
}

export interface PermissionDeniedProps {
  title?: string;
  /** Who can see this, e.g. "Campus admins of this campus and the HQ team." */
  whoCanSee: string;
  action?: ReactNode;
  className?: string;
}

/**
 * Explains who can see the content. It accepts no data props by design, so nothing about the
 * protected record (not even its name) can leak through it.
 */
export function PermissionDenied({
  title = "You don't have access to this",
  whoCanSee,
  action,
  className,
}: PermissionDeniedProps) {
  return (
    <section
      aria-label={title}
      className={cn(
        "flex flex-col items-center gap-3 rounded-card border border-border-subtle bg-card-bg p-8 text-center",
        className,
      )}
    >
      <LockIcon className="size-8 text-text-muted" />
      <h2 className="text-xl font-semibold text-foreground">{title}</h2>
      <p className="max-w-prose text-sm text-text-muted">Visible to: {whoCanSee}</p>
      {action ? <div className="mt-1">{action}</div> : null}
    </section>
  );
}

/** A placeholder block; hidden from assistive tech (wrap groups in LoadingRegion). */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-skeleton=""
      className={cn("rounded-control bg-surface-sunken motion-safe:animate-pulse", className)}
    />
  );
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("flex flex-col gap-2", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-4", i === lines - 1 ? "w-2/3" : "w-full")} />
      ))}
    </div>
  );
}

/**
 * Wraps skeletons with the same layout as the loaded view (plan.md §15.4) and announces
 * "Loading <label>…" once to screen readers.
 */
export function LoadingRegion({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">Loading {label}…</span>
      {children}
    </div>
  );
}
