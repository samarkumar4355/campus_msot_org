import type { Metadata } from "next";

import { OssHandleContent } from "@/components/oss/page-content";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Open Source Detail",
  robots: { index: false, follow: false },
};
export default async function Page({ params }: { readonly params: Promise<{ handle: string }> }) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  return (
    <OssHandleContent viewer={access.data.viewer} zone="admin" handle={(await params).handle} />
  );
}
