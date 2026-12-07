"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import type { FilterShape, ListDefinition, ListQuery } from "@campus-msot/core/list";

/**
 * Keeps a ListQuery in the URL (shareable, back/forward friendly). Reading is lenient
 * (`fromSearchParams`), writing omits defaults. Uses `router.replace` without scrolling so paging
 * does not flood history or jump the page, with an optimistic state keyed by the current search
 * string so controlled inputs stay responsive while Next.js commits the URL transition.
 *
 * `useSearchParams` needs a <Suspense> boundary above the component in statically rendered routes
 * (Next 16 docs).
 */
export function useUrlListQuery<S extends string, F extends FilterShape>(
  definition: ListDefinition<S, F>,
): [ListQuery<S, F>, (next: ListQuery<S, F>) => void] {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlKey = searchParams.toString();

  const parsed = useMemo(
    () => definition.fromSearchParams(new URLSearchParams(urlKey)),
    [definition, urlKey],
  );

  const [optimistic, setOptimistic] = useState<{
    readonly key: string;
    readonly query: ListQuery<S, F>;
  } | null>(null);

  const query = optimistic && optimistic.key === urlKey ? optimistic.query : parsed;

  const setQuery = useCallback(
    (next: ListQuery<S, F>) => {
      const qs = definition.toSearchParams(next).toString();
      if (qs !== urlKey) {
        setOptimistic({ key: urlKey, query: next });
      }
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [definition, pathname, router, urlKey],
  );

  return [query, setQuery];
}
