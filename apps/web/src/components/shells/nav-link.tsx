import Link from "next/link";

import { isActive, type NavItem } from "./nav-config";

import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * Renders a nav entry. Live entries are links with `aria-current="page"` when active (shown by
 * weight and a marker, not colour alone). Planned entries (dev gallery only) are inert text with a
 * visible "(planned)" label, never a link.
 */
export function NavLink({
  item,
  pathname,
  className,
  activeClassName,
  children,
}: {
  item: NavItem;
  pathname: string;
  className?: string;
  activeClassName?: string;
  children?: ReactNode;
}) {
  const content = children ?? item.label;
  if (item.status !== "live") {
    return (
      <span
        aria-disabled="true"
        data-nav-status="planned"
        className={cn(className, "cursor-not-allowed text-text-muted")}
      >
        {content}
        <span className="ml-1 text-xs">(planned)</span>
      </span>
    );
  }
  const active = isActive(item, pathname);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(className, active && cn("font-semibold text-foreground", activeClassName))}
    >
      {content}
    </Link>
  );
}

export function SkipLink() {
  return (
    <a
      href="#main-content"
      className="sr-only z-[70] rounded-control bg-surface-raised px-3 py-2 text-sm font-medium text-foreground shadow-overlay focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
    >
      Skip to main content
    </a>
  );
}

export function Brand({ suffix }: { suffix?: string }) {
  return (
    <span className="inline-flex items-baseline gap-2 font-semibold whitespace-nowrap">
      <span className="text-accent-text">Campus MSOT</span>
      {suffix ? <span className="text-sm font-medium text-text-muted">{suffix}</span> : null}
    </span>
  );
}
