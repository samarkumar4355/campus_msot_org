import { LoadingRegion, Skeleton } from "@/components/ui/feedback";

export default function WorkDetailLoading() {
  return (
    <LoadingRegion label="work submission" className="flex flex-col gap-5">
      <Skeleton className="h-6 w-36" />
      <Skeleton className="h-9 w-56" />
      <Skeleton className="h-6 w-32" />
      <Skeleton className="h-60 w-full" />
      <Skeleton className="h-80 w-full" />
    </LoadingRegion>
  );
}
