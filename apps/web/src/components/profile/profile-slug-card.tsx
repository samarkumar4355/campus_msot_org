"use client";

import { useActionState } from "react";

import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { initialFormState } from "@/lib/form-state";
import { regenerateProfileSlugFormAction } from "@/lib/profile-actions";

interface ProfileSlugCardProps {
  readonly profileSlug: string | null;
  readonly regeneratedAt: Date | null;
}

export function ProfileSlugCard({ profileSlug, regeneratedAt }: ProfileSlugCardProps) {
  const [state, formAction] = useActionState(regenerateProfileSlugFormAction, initialFormState);
  const used = regeneratedAt !== null;

  return (
    <section
      aria-labelledby="profile-slug-heading"
      className="flex flex-col gap-3 rounded-card border border-border-subtle bg-card-bg p-5"
      data-testid="profile-slug-card"
    >
      <div>
        <h2 id="profile-slug-heading" className="text-lg font-semibold">
          Shareable profile link
        </h2>
        <p className="text-sm text-text-muted">
          Verified students can open your profile at this link. You can regenerate it once.
        </p>
      </div>

      <p className="font-mono text-sm" data-testid="profile-slug-value">
        {profileSlug ? `/app/students/${profileSlug}` : "Assigned once your profile is saved."}
      </p>

      <form action={formAction} className="flex flex-col items-start gap-2">
        <FormStatusMessage state={state} />
        <SubmitButton
          size="sm"
          variant="secondary"
          disabled={!profileSlug || used}
          loadingText="Regenerating…"
        >
          {used ? "Profile link already regenerated" : "Regenerate profile link"}
        </SubmitButton>
      </form>
    </section>
  );
}
