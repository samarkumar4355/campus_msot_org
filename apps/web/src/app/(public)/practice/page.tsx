import { PracticeHub } from "@/components/practice/practice-pages";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";
import { PRACTICE_TRACKS } from "@/lib/practice-catalog";

export const metadata = {
  title: "Interview Practice",
};

export default async function PracticePage() {
  await enforceSuperAdminMfaSetup();

  return <PracticeHub tracks={PRACTICE_TRACKS} />;
}
