import { notFound } from "next/navigation";

import { PROGRAMMING_PLATFORMS, type ProgrammingPlatform } from "@campus-msot/core/dal";

import type { Metadata } from "next";

import { RankingsPageContent } from "@/components/programming/rankings-page-content";
import { loadRankingsPage } from "@/lib/rankings-page";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Programming Rankings · Campus Admin",
  robots: { index: false, follow: false },
};

function isPlatform(value: string): value is ProgrammingPlatform {
  return (PROGRAMMING_PLATFORMS as readonly string[]).includes(value);
}

export default async function AdminRankingsPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ platform: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { platform } = await params;
  if (!isPlatform(platform)) notFound();
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const data = await loadRankingsPage(access.data.viewer, "admin", platform, await searchParams);
  return <RankingsPageContent data={data} />;
}
