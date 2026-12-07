import type { Metadata } from "next";

import { OssPageContent } from "@/components/oss/page-content";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Open Source Tracker",
  robots: { index: false, follow: false },
};
export default async function Page({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | undefined>>;
}) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  return <OssPageContent viewer={access.data.viewer} zone="hq" params={await searchParams} />;
}
