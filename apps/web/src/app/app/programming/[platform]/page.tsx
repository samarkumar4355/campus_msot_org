import { notFound } from "next/navigation";

import { PROGRAMMING_PLATFORMS, type ProgrammingPlatform } from "@campus-msot/core/dal";

import type { Metadata } from "next";

import { ProgrammingPageContent } from "@/components/programming/page-content";
import { loadProgrammingPage } from "@/lib/programming-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Programming",
  robots: { index: false, follow: false },
};

function isPlatform(value: string): value is ProgrammingPlatform {
  return (PROGRAMMING_PLATFORMS as readonly string[]).includes(value);
}

export default async function ProgrammingPlatformPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ platform: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { platform } = await params;
  if (!isPlatform(platform)) notFound();
  const access = await checkMemberZoneAccess(`/app/programming/${platform}`);
  if (!access.allowed) return null;
  const data = await loadProgrammingPage(access.data.viewer, platform, await searchParams);
  return <ProgrammingPageContent data={data} />;
}
