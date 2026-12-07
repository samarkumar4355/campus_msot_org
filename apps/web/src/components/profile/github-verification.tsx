"use client";

import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { startGithubVerificationForm, unlinkGithubVerificationForm } from "@/lib/github-actions";

export interface GithubVerificationProps {
  readonly verified?: boolean;
  readonly login?: string;
  readonly returnPath: "/app/onboarding" | "/app/me/profile";
}
const messages: Readonly<Record<string, string>> = {
  verified: "GitHub ownership verified.",
  mismatch: "GitHub verified. Your saved handle was updated to the account you authorized.",
  conflict: "This GitHub identity is linked to another student. Contact your campus admin.",
  unlinked: "GitHub verification removed. Your required profile link is retained.",
  failed: "GitHub verification could not finish. Please try again.",
  unavailable:
    "GitHub verification is not configured or is temporarily unavailable. Contact your campus admin.",
};
export function GithubVerification({
  returnPath,
  verified = false,
  login,
}: GithubVerificationProps) {
  const status = useSearchParams().get("github");
  const message = status ? (messages[status] ?? null) : null;
  return (
    <section
      className="rounded-card border border-border-subtle bg-card-bg p-4"
      aria-label="GitHub ownership"
    >
      <h2 className="font-semibold">GitHub ownership</h2>
      <p className="mt-2 text-sm">
        {verified ? `Verified: ${login ?? "GitHub account"}` : "Ownership not verified"}
      </p>
      <p className="my-2 text-sm text-text-muted">
        Verify the account you own. GitHub grants public identity access only. Your access token is
        discarded after verification.
      </p>
      {message ? (
        <p role="status" className="mb-3 text-sm">
          {message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <form action={startGithubVerificationForm}>
          <input type="hidden" name="returnPath" value={returnPath} />
          <Button type="submit">Verify with GitHub</Button>
        </form>
        <form action={unlinkGithubVerificationForm}>
          <input type="hidden" name="returnPath" value={returnPath} />
          <Button type="submit" variant="secondary">
            Remove verification
          </Button>
        </form>
      </div>
    </section>
  );
}
