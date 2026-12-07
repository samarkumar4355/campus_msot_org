import { LoadingRegion, Skeleton } from "@/components/ui/feedback";

export function WorkLoading() {
  return (
    <LoadingRegion label="your work" className="flex flex-col gap-6">
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-12 w-full" />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex flex-col gap-3">
          <Skeleton className="h-6 w-36" />
          <Skeleton className="h-32 w-full" />
        </div>
      ))}
    </LoadingRegion>
  );
}
