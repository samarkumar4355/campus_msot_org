import { notFound } from "next/navigation";

import type { Metadata } from "next";

import { PracticeTopicPreview } from "@/components/practice/practice-topic-page";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";
import { getPracticeTopic } from "@/lib/practice-catalog";

type PracticeTopicPageProps = {
  params: Promise<{ category: string; topic: string }>;
};

export async function generateMetadata({ params }: PracticeTopicPageProps): Promise<Metadata> {
  const { category, topic } = await params;
  const result = getPracticeTopic(category, topic);

  return {
    title: result
      ? `${result.topic.title} | ${result.track.title} | Interview Practice`
      : "Topic not found",
  };
}

export default async function PracticeTopicPage({ params }: PracticeTopicPageProps) {
  await enforceSuperAdminMfaSetup();

  const { category, topic } = await params;
  const result = getPracticeTopic(category, topic);
  if (!result) notFound();

  return <PracticeTopicPreview track={result.track} topic={result.topic} />;
}
