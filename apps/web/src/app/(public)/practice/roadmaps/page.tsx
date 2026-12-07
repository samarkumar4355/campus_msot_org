import type { Metadata } from "next";

import { PracticeRoadmapsPreview } from "@/components/practice/practice-index-pages";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Roadmaps | Interview Practice",
};

export default async function PracticeRoadmapsPage() {
  await enforceSuperAdminMfaSetup();

  return <PracticeRoadmapsPreview />;
}
