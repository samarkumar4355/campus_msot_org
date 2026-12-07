import { LoadingRegion, Skeleton, SkeletonText } from "@/components/ui/feedback";

/** Loading state for every /hq page (plan.md §15.4): same layout as the loaded views. */
export default function HqLoading() {
  return (
    <LoadingRegion label="HQ page" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-8 w-64" />
      </div>
      <div className="rounded-card border border-border-subtle p-5">
        <SkeletonText lines={5} />
      </div>
    </LoadingRegion>
  );
}
