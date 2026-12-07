import type { ReactNode } from "react";

/** Marks gallery content as sample data (G5): nothing here is live. */
export function DevSampleBadge() {
  return (
    <span className="inline-flex items-center rounded-full border border-warning-border bg-warning-bg px-2 py-0.5 text-xs font-semibold tracking-wide text-warning-fg uppercase">
      Dev sample
    </span>
  );
}

export function DevSampleBanner({ children }: { children?: ReactNode }) {
  return (
    <div
      role="note"
      className="flex flex-wrap items-center gap-2 rounded-card border border-warning-border bg-warning-bg px-4 py-3 text-sm text-warning-fg"
    >
      <DevSampleBadge />
      <span>
        {children ??
          "Development gallery. Every name, number and link on this page is a DEV SAMPLE, not live data."}
      </span>
    </div>
  );
}

export function GallerySection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 border-t border-border-subtle pt-6"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={id} className="text-2xl font-semibold">
          {title}
        </h2>
        <DevSampleBadge />
      </div>
      {children}
    </section>
  );
}
