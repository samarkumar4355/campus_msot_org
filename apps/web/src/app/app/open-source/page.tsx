import type { Metadata } from "next";

import { OssPageContent } from "@/components/oss/page-content";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Open Source Tracker",
  robots: { index: false, follow: false },
};
export default async function Page({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | undefined>>;
}) {
  const access = await checkMemberZoneAccess("/app/open-source");
  if (!access.allowed) return null;
  return <OssPageContent viewer={access.data.viewer} zone="app" params={await searchParams} />;
}
