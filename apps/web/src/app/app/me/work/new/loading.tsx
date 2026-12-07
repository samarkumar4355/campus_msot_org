import { LoadingRegion, Skeleton } from "@/components/ui/feedback";

export default function WorkFormLoading() {
  return (
    <LoadingRegion label="work form" className="flex flex-col gap-5">
      <Skeleton className="h-6 w-36" />
      <Skeleton className="h-9 w-56" />
      <Skeleton className="h-12 w-full" />
      <div className="grid gap-4 rounded-card border border-border-subtle p-5 sm:grid-cols-2">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-12 w-full" />
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}
