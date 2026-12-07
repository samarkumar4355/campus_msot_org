"use client";

import { useState } from "react";

import { cn } from "@/lib/cn";

/**
 * A product logo or screenshot with a soft shimmering placeholder behind it until the image has
 * loaded. The image itself is never hidden, so it still shows if scripts are slow or off.
 * Signed Supabase URLs expire, so next/image caching does not apply.
 */
export function ProductImage({
  src,
  alt,
  className,
  placeholderClassName,
}: {
  readonly src: string;
  readonly alt: string;
  readonly className?: string;
  /** Extra wrapper classes while loading, e.g. a minimum width for screenshots. */
  readonly placeholderClassName?: string;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <span
      className={cn(
        "block shrink-0 overflow-hidden rounded-card",
        !loaded && ["bg-surface-sunken motion-safe:animate-pulse", placeholderClassName],
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        // The image can finish loading before React hydrates, so check on mount too.
        ref={(img) => {
          if (img?.complete) setLoaded(true);
        }}
        src={src}
        alt={alt}
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(true)}
        className={className}
      />
    </span>
  );
}
