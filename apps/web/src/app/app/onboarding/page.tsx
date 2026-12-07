import type { Metadata } from "next";

import { OnboardingWizard, type OnboardingStep } from "@/components/onboarding/onboarding-wizard";
import { loadOnboardingPage } from "@/lib/onboarding-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Complete your profile",
  robots: { index: false, follow: false },
};

function parseStep(raw: string | undefined): OnboardingStep {
  return raw === "2" ? 2 : raw === "3" ? 3 : 1;
}

/**
 * `/app/onboarding` (Prompt 10.3; plan.md §5.3, §6.3): allowed while the profile is incomplete; a
 * complete profile is redirected to `/app` by the member gate.
 */
export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string; resume?: string }>;
}) {
  const access = await checkMemberZoneAccess("/app/onboarding");
  if (!access.allowed) return null;
  const params = await searchParams;
  const data = await loadOnboardingPage(access.data.viewer);

  // Steps 2 and 3 need the required links first.
  const requestedStep = parseStep(params.step);
  const requiredDone = data.snapshot.missingRequired.every((m) => m.startsWith("Batch"));
  const step: OnboardingStep = requiredDone ? requestedStep : 1;

  return (
    <OnboardingWizard
      step={step}
      snapshot={data.snapshot}
      preview={data.preview}
      previewWithResume={data.previewWithResume}
      resumeWarning={params.resume === "warn"}
      redirectedFromLaterStep={!requiredDone && requestedStep !== 1}
    />
  );
}
