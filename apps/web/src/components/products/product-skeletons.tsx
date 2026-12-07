import { LoadingRegion, Skeleton, SkeletonText } from "@/components/ui/feedback";

/** Same layout as the Products list: heading, filters and a grid of cards. */
export function ProductListSkeleton() {
  return (
    <LoadingRegion label="products" className="flex flex-col gap-5">
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className="flex flex-wrap gap-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-36" />
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div
            key={i}
            className="flex flex-col gap-3 rounded-card border border-border-subtle bg-card-bg p-4"
          >
            <div className="flex items-start gap-3">
              <Skeleton className="size-12 shrink-0 rounded-card" />
              <SkeletonText lines={2} className="flex-1" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-6 w-16" />
              <Skeleton className="h-6 w-16" />
            </div>
            <Skeleton className="h-4 w-1/2" />
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}

/** Same layout as the add and edit pages: a heading and a stack of form fields. */
export function ProductFormSkeleton() {
  return (
    <LoadingRegion label="product form" className="flex flex-col gap-5">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-8 w-56 max-w-full" />
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-full max-w-xl" />
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Same layout as a product page: logo and title, about, then votes and reviews. */
export function ProductDetailSkeleton() {
  return (
    <LoadingRegion label="product" className="flex flex-col gap-6">
      <Skeleton className="h-4 w-32" />
      <div className="flex items-start gap-4">
        <Skeleton className="size-20 shrink-0 rounded-card" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-8 w-56 max-w-full" />
          <Skeleton className="h-4 w-72 max-w-full" />
          <div className="flex gap-2">
            <Skeleton className="h-6 w-16" />
            <Skeleton className="h-6 w-16" />
          </div>
        </div>
      </div>
      <div className="space-y-2">
        <Skeleton className="h-6 w-24" />
        <SkeletonText lines={4} />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-6 w-24" />
        <div className="flex gap-2">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-8 w-28" />
        </div>
      </div>
      <Skeleton className="h-32 w-full rounded-card" />
    </LoadingRegion>
  );
}
