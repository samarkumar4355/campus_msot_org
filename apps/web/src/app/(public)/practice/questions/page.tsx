import type { Metadata } from "next";

import { PracticeQuestionsPreview } from "@/components/practice/practice-index-pages";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";
import { PRACTICE_TRACKS } from "@/lib/practice-catalog";

export const metadata: Metadata = {
  title: "Question Bank | Interview Practice",
};

export default async function PracticeQuestionsPage() {
  await enforceSuperAdminMfaSetup();

  return <PracticeQuestionsPreview tracks={PRACTICE_TRACKS} />;
}
