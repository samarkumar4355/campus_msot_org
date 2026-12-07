import type { Metadata } from "next";

import { OssHandleContent } from "@/components/oss/page-content";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Open Source Detail",
  robots: { index: false, follow: false },
};
export default async function Page({ params }: { readonly params: Promise<{ handle: string }> }) {
  const access = await checkMemberZoneAccess("/app/open-source");
  if (!access.allowed) return null;
  return <OssHandleContent viewer={access.data.viewer} zone="app" handle={(await params).handle} />;
}
