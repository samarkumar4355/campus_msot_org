import { LoadingRegion, Skeleton } from "@/components/ui/feedback";

export default function OverviewLoading() {
  return (
    <LoadingRegion label="Campus overview" className="space-y-5">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-64 w-full" />
    </LoadingRegion>
  );
}
