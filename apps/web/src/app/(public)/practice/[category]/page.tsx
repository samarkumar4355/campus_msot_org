import { notFound } from "next/navigation";

import type { Metadata } from "next";

import { PracticeTrackPreview } from "@/components/practice/practice-pages";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";
import { getPracticeTrack } from "@/lib/practice-catalog";

type PracticeCategoryPageProps = {
  params: Promise<{ category: string }>;
};

export async function generateMetadata({ params }: PracticeCategoryPageProps): Promise<Metadata> {
  const { category } = await params;
  const track = getPracticeTrack(category);

  return { title: track ? `${track.title} | Interview Practice` : "Track not found" };
}

export default async function PracticeCategoryPage({ params }: PracticeCategoryPageProps) {
  await enforceSuperAdminMfaSetup();

  const { category } = await params;
  const track = getPracticeTrack(category);
  if (!track) notFound();

  return <PracticeTrackPreview track={track} />;
}
