import { Suspense } from "react";

import { DevSampleBanner } from "../_components/dev-sample";
import { ComponentGallery } from "./gallery";

import { LoadingRegion, Skeleton } from "@/components/ui/feedback";

export default function DevComponentsPage() {
  // Fixed per request and passed down, so relative times render the same on server and client.
  const now = new Date().toISOString();
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto flex max-w-[1280px] flex-col gap-8 px-4 py-8 outline-none"
    >
      <div className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold">Component gallery</h1>
        <DevSampleBanner />
      </div>
      {/* useSearchParams (DataTable URL state) needs a Suspense boundary. */}
      <Suspense
        fallback={
          <LoadingRegion label="gallery">
            <Skeleton className="h-96" />
          </LoadingRegion>
        }
      >
        <ComponentGallery now={now} />
      </Suspense>
    </main>
  );
}
