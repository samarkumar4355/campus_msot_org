import { LoadingRegion, Skeleton } from "@/components/ui/feedback";

export default function AdminLoading() {
  return (
    <LoadingRegion label="Campus overview" className="space-y-5">
      <Skeleton className="h-8 w-64" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-28 w-full" />
        ))}
      </div>
    </LoadingRegion>
  );
}
