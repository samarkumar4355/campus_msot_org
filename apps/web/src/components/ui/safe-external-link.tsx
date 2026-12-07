import { parseSafeExternalUrl } from "@campus-msot/core/url";

import { ExternalLinkIcon } from "./icons";

import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export const EXTERNAL_LINK_REL = "noopener noreferrer nofollow ugc";

export interface SafeExternalLinkProps {
  /** User-supplied URL. Only `https:` without credentials (≤ 2048 chars) becomes a link. */
  href: string | null | undefined;
  /** Link text. The hostname is always shown as well, so users see where they are going. */
  children?: ReactNode;
  /** Rendered (as plain text) when the URL is refused. Defaults to nothing. */
  fallback?: ReactNode;
  className?: string;
}

/**
 * Renders user-supplied links safely (plan.md §10.5): refuses `javascript:`, `data:`, `http:`,
 * credential URLs and anything unparsable, never rendering them as an anchor; opens in a new tab
 * with `rel="noopener noreferrer nofollow ugc"`.
 */
export function SafeExternalLink({
  href,
  children,
  fallback = null,
  className,
}: SafeExternalLinkProps) {
  const parsed = parseSafeExternalUrl(href);
  if (!parsed.ok) {
    return fallback ? <span data-link-refused={parsed.reason}>{fallback}</span> : null;
  }
  return (
    <a
      href={parsed.href}
      target="_blank"
      rel={EXTERNAL_LINK_REL}
      className={cn(
        "inline-flex max-w-full items-center gap-1 text-accent-text underline underline-offset-2 hover:no-underline",
        className,
      )}
    >
      <span className="truncate">
        {children ? (
          <>
            {children} <span className="text-inherit">({parsed.hostname})</span>
          </>
        ) : (
          parsed.hostname
        )}
      </span>
      <ExternalLinkIcon className="size-3.5" />{" "}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
