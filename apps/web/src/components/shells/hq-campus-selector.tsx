"use client";

import { useRouter } from "next/navigation";
import { useId, useSyncExternalStore, useTransition } from "react";

import { ChevronDownIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";

export interface HqCampusSelectorOption {
  readonly id: string;
  readonly label: string;
}

const COOKIE = "msot.hq_campus";
const subscribeToHydration = (): (() => void) => () => undefined;
const clientHydrated = (): boolean => true;
const serverHydrated = (): boolean => false;

/**
 * "All campuses / one campus" filter in the HQ top bar (DS-5). It only sets a cookie and refreshes
 * the page; server components read it to filter lists. It grants and narrows nothing.
 */
export function HqCampusSelector({
  options,
  selectedId,
}: {
  options: readonly HqCampusSelectorOption[];
  selectedId: string | null;
}) {
  const id = useId();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const hydrated = useSyncExternalStore(subscribeToHydration, clientHydrated, serverHydrated);

  function onChange(value: string) {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = value
      ? `${COOKIE}=${encodeURIComponent(value)}; Path=/hq; Max-Age=31536000; SameSite=Lax${secure}`
      : `${COOKIE}=; Path=/hq; Max-Age=0; SameSite=Lax${secure}`;
    startTransition(() => {
      if (window.location.pathname === "/hq/verification" && window.location.search) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Reload the shared layout after changing its cookie and clearing queue parameters.
        window.location.assign("/hq/verification");
      } else if (
        (window.location.pathname === "/hq" ||
          window.location.pathname.startsWith("/hq/reports/")) &&
        window.location.search
      ) {
        const params = new URLSearchParams(window.location.search);
        params.set("campusId", value);
        for (const key of ["batchId", "sectionId", "page"]) params.delete(key);
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Reload synchronizes the HQ cookie, shared layout and analytics URL filter.
        window.location.assign(`${window.location.pathname}?${params}`);
      } else router.refresh();
    });
  }

  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="sr-only text-sm text-text-muted sm:not-sr-only">
        Campus filter
      </label>
      <div className="relative">
        <select
          id={id}
          value={selectedId ?? ""}
          disabled={!hydrated || pending}
          onChange={(event) => onChange(event.target.value)}
          aria-busy={!hydrated || pending}
          className={cn(
            "h-9 max-w-40 appearance-none truncate rounded-control border border-border-strong bg-surface-raised pr-8 pl-2 text-sm sm:max-w-64",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
          )}
        >
          <option value="">All campuses</option>
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-text-muted" />
      </div>
    </div>
  );
}
