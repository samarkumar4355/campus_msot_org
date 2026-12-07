import { LoadingRegion, SkeletonText } from "@/components/ui/feedback";

export default function LoadingJobs() {
  return (
    <LoadingRegion label="Jobs">
      <SkeletonText lines={5} />
    </LoadingRegion>
  );
}
