import type { ReactNode } from "react";

/** HQ detail view: HQ is view-only, so records are shown without edit controls. */
export function ReadOnlyRecord({
  title,
  items,
}: {
  readonly title: string;
  readonly items: readonly (readonly [label: string, value: ReactNode])[];
}) {
  return (
    <section className="space-y-3" aria-labelledby="read-only-record-title">
      <h1 id="read-only-record-title" className="text-2xl font-semibold">
        {title}
      </h1>
      <p className="text-sm text-text-muted">
        HQ is view-only. The campus manager of this campus makes changes.
      </p>
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {items.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="font-medium">{label}</dt>
            <dd className="min-w-0 whitespace-pre-line break-words">{value ?? "Not recorded"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
