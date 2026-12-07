import { LoadingRegion, Skeleton, SkeletonText } from "@/components/ui/feedback";

export default function StudentDirectoryLoading() {
  return (
    <LoadingRegion label="Loading student directory" className="flex flex-col gap-6">
      <div className="space-y-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-8 w-52" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="rounded-card border border-border-subtle bg-card-bg p-4">
            <SkeletonText lines={3} />
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}
