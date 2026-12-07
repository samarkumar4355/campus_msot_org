import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { PROGRAMMING_PLATFORMS, type ProgrammingPlatform } from "@campus-msot/core/dal";

import type { Metadata } from "next";

import { RankingsPageContent } from "@/components/programming/rankings-page-content";
import { HQ_CAMPUS_COOKIE } from "@/lib/hq-campus-filter";
import { loadRankingsPage } from "@/lib/rankings-page";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Programming Rankings · Mirai HQ",
  robots: { index: false, follow: false },
};

function isPlatform(value: string): value is ProgrammingPlatform {
  return (PROGRAMMING_PLATFORMS as readonly string[]).includes(value);
}

export default async function HqRankingsPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ platform: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { platform } = await params;
  if (!isPlatform(platform)) notFound();
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const hqCampusCookieId = (await cookies()).get(HQ_CAMPUS_COOKIE)?.value ?? null;
  const data = await loadRankingsPage(access.data.viewer, "hq", platform, await searchParams, {
    hqCampusCookieId,
  });
  return <RankingsPageContent data={data} />;
}
