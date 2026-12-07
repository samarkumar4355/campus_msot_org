import { LoadingRegion, Skeleton } from "@/components/ui/feedback";

export default function NotificationsLoading() {
  return (
    <LoadingRegion label="notifications" className="flex flex-col gap-5">
      <Skeleton className="h-9 w-48" />
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-40 w-full" />
      ))}
    </LoadingRegion>
  );
}
