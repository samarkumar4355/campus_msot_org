"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import {
  normalizeProfileLink,
  normalizeResumeUrl,
  type ProfileHandlePlatform,
} from "@campus-msot/core/profiles";

import type { MemberPreview, OwnProfileSnapshot } from "@campus-msot/core/dal";

import { GithubVerification } from "@/components/profile/github-verification";
import { MemberPreviewCard } from "@/components/profile/member-preview-card";
import { HandleField, RosterCard } from "@/components/profile/profile-fields";
import { buttonClasses } from "@/components/ui/button";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";
import {
  finishOnboardingFormAction,
  saveOnboardingOptionalFormAction,
  saveOnboardingRequiredFormAction,
} from "@/lib/onboarding-actions";

export type OnboardingStep = 1 | 2 | 3;

const STEPS: readonly { readonly n: OnboardingStep; readonly label: string }[] = [
  { n: 1, label: "Required links" },
  { n: 2, label: "Optional details" },
  { n: 3, label: "How others see you" },
];

/** Onboarding wizard (Prompt 10.3; plan.md §6.3). Each step is saved and checked on the server. */
export function OnboardingWizard({
  step,
  snapshot,
  preview,
  previewWithResume,
  resumeWarning,
  redirectedFromLaterStep,
}: {
  readonly step: OnboardingStep;
  readonly snapshot: OwnProfileSnapshot;
  readonly preview: MemberPreview;
  readonly previewWithResume: MemberPreview;
  readonly resumeWarning: boolean;
  readonly redirectedFromLaterStep: boolean;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-text-muted">Member Portal</p>
        <h1 className="text-2xl font-semibold">Complete your profile</h1>
        <p className="text-sm text-text-muted">
          Add your required links to unlock the member portal. Practice stays open while you do
          this.
        </p>
      </div>

      <ol aria-label="Onboarding steps" className="flex flex-wrap gap-2 text-sm">
        {STEPS.map((s) => (
          <li
            key={s.n}
            aria-current={s.n === step ? "step" : undefined}
            className={
              s.n === step
                ? "rounded-control border border-border-strong bg-card-bg px-3 py-1.5 font-semibold"
                : "rounded-control border border-border-subtle px-3 py-1.5 text-text-muted"
            }
          >
            {s.n}. {s.label}
          </li>
        ))}
      </ol>

      <RosterCard snapshot={snapshot} />

      {redirectedFromLaterStep ? (
        <Notice tone="info">Add the required links first. Then you can continue.</Notice>
      ) : null}

      {step === 1 ? <RequiredStep snapshot={snapshot} /> : null}
      {step === 2 ? <OptionalStep snapshot={snapshot} resumeWarning={resumeWarning} /> : null}
      {step === 3 ? (
        <FinishStep snapshot={snapshot} preview={preview} previewWithResume={previewWithResume} />
      ) : null}
    </div>
  );
}

function currentHandle(snapshot: OwnProfileSnapshot, platform: ProfileHandlePlatform): string {
  return snapshot.handles.find((h) => h.platform === platform)?.url ?? "";
}

function RequiredStep({ snapshot }: { readonly snapshot: OwnProfileSnapshot }) {
  const [state, formAction] = useActionState(saveOnboardingRequiredFormAction, initialFormState);
  const [resume, setResume] = useState(
    submittedValue(state, "resumeUrl") ?? snapshot.profile.resumeUrl ?? "",
  );
  const resumeCheck = resume.trim() ? normalizeResumeUrl(resume) : null;

  return (
    <section className="rounded-card border border-border-subtle bg-card-bg p-5">
      <h2 className="mb-1 text-lg font-semibold">Step 1: Required links</h2>
      <p className="mb-4 text-sm text-text-muted">
        All four are required. Paste a profile link or type your username.
      </p>
      <form action={formAction} noValidate className="flex flex-col gap-4">
        <FormStatusMessage
          state={state}
          fieldLabels={{
            github: "GitHub",
            linkedin: "LinkedIn",
            resumeUrl: "Resume URL",
            leetcode: "LeetCode",
          }}
          idPrefix="onb-"
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <HandleField
            state={state}
            platform="github"
            initial={currentHandle(snapshot, "github")}
            required
          />
          <HandleField
            state={state}
            platform="linkedin"
            initial={currentHandle(snapshot, "linkedin")}
            required
          />
          <Input
            id="onb-resumeUrl"
            name="resumeUrl"
            label="Resume URL"
            required
            type="url"
            inputMode="url"
            maxLength={2048}
            autoComplete="off"
            value={resume}
            onChange={(e) => setResume(e.target.value)}
            error={fieldError(state, "resumeUrl")}
            hint={
              resumeCheck
                ? resumeCheck.ok
                  ? (resumeCheck.value.warning ?? "✓ Link looks good.")
                  : resumeCheck.error.message
                : "A share link from Google Drive, OneDrive or Dropbox that opens without signing in."
            }
          />
          <HandleField
            state={state}
            platform="leetcode"
            initial={currentHandle(snapshot, "leetcode")}
            required
          />
        </div>
        <p className="text-sm text-text-muted">
          Verify your GitHub ownership below after saving your links.
        </p>
        <div>
          <SubmitButton loadingText="Saving…">Save and continue</SubmitButton>
        </div>
      </form>
      <GithubVerification
        verified={snapshot.handles.find((h) => h.platform === "github")?.ownershipVerified === true}
        login={snapshot.handles.find((h) => h.platform === "github")?.handle}
        returnPath="/app/onboarding"
      />
    </section>
  );
}

function OptionalStep({
  snapshot,
  resumeWarning,
}: {
  readonly snapshot: OwnProfileSnapshot;
  readonly resumeWarning: boolean;
}) {
  const [state, formAction] = useActionState(saveOnboardingOptionalFormAction, initialFormState);
  const [portfolio, setPortfolio] = useState(
    submittedValue(state, "portfolioUrl") ?? snapshot.profile.portfolioUrl ?? "",
  );
  const portfolioCheck = portfolio.trim() ? normalizeProfileLink(portfolio) : null;
  const text = (name: string, initial: string | null) =>
    submittedValue(state, name) ?? initial ?? "";

  return (
    <section className="rounded-card border border-border-subtle bg-card-bg p-5">
      <h2 className="mb-1 text-lg font-semibold">Step 2: Optional details</h2>
      <p className="mb-4 text-sm text-text-muted">
        Everything here is optional. You can add or change it later.
      </p>
      {resumeWarning ? (
        <Notice tone="warning" className="mb-4">
          Your resume link is not from Google Drive, OneDrive or Dropbox. Check that it opens
          without signing in.
        </Notice>
      ) : null}
      <form action={formAction} noValidate className="flex flex-col gap-4">
        <FormStatusMessage
          state={state}
          fieldLabels={{
            codeforces: "Codeforces",
            codechef: "CodeChef",
            gfg: "GeeksforGeeks",
            hackerrank: "HackerRank",
            portfolioUrl: "Portfolio",
            bio: "Bio",
            skills: "Skills",
            track: "Track",
            phone: "Phone",
          }}
          idPrefix="onb-"
        />
        <div className="grid gap-4 sm:grid-cols-2">
          {(["codeforces", "codechef", "gfg", "hackerrank"] as const).map((p) => (
            <HandleField key={p} state={state} platform={p} initial={currentHandle(snapshot, p)} />
          ))}
          <Input
            id="onb-portfolioUrl"
            name="portfolioUrl"
            label="Portfolio"
            type="url"
            inputMode="url"
            maxLength={2048}
            value={portfolio}
            onChange={(e) => setPortfolio(e.target.value)}
            error={fieldError(state, "portfolioUrl")}
            hint={
              portfolioCheck
                ? portfolioCheck.ok
                  ? "✓ Link looks good."
                  : portfolioCheck.error.message
                : "Any https:// link."
            }
          />
          {snapshot.trackOptions ? (
            <Select
              id="onb-track"
              name="track"
              label="Track"
              placeholder="No track"
              options={snapshot.trackOptions.map((t) => ({ value: t, label: t }))}
              defaultValue={text("track", snapshot.profile.track)}
              error={fieldError(state, "track")}
            />
          ) : (
            <Input
              id="onb-track"
              name="track"
              label="Track"
              maxLength={80}
              defaultValue={text("track", snapshot.profile.track)}
              error={fieldError(state, "track")}
            />
          )}
          <Input
            id="onb-phone"
            name="phone"
            label="Phone"
            type="tel"
            maxLength={32}
            defaultValue={text("phone", snapshot.phone)}
            error={fieldError(state, "phone")}
            hint="Visible to your campus admins only."
          />
        </div>
        <Textarea
          id="onb-bio"
          name="bio"
          label="Bio"
          rows={3}
          maxLength={600}
          defaultValue={text("bio", snapshot.profile.bio)}
          error={fieldError(state, "bio")}
          hint="Up to 600 characters."
        />
        <Input
          id="onb-skills"
          name="skills"
          label="Skills"
          defaultValue={text("skills", snapshot.profile.skills.join(", "))}
          error={fieldError(state, "skills")}
          hint="Separate with commas, up to 30 (e.g. TypeScript, PostgreSQL)."
        />
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton loadingText="Saving…">Save and continue</SubmitButton>
          <Link href="/app/onboarding?step=3" className={buttonClasses("secondary", "md")}>
            Skip for now
          </Link>
          <Link href="/app/onboarding?step=1" className="text-sm underline">
            Back
          </Link>
        </div>
      </form>
    </section>
  );
}

function FinishStep({
  snapshot,
  preview,
  previewWithResume,
}: {
  readonly snapshot: OwnProfileSnapshot;
  readonly preview: MemberPreview;
  readonly previewWithResume: MemberPreview;
}) {
  const [state, formAction] = useActionState(finishOnboardingFormAction, initialFormState);
  const [share, setShare] = useState(snapshot.profile.shareResumeWithMembers);
  const batchMissing = snapshot.missingRequired.some((m) => m.startsWith("Batch"));

  return (
    <section className="rounded-card border border-border-subtle bg-card-bg p-5">
      <h2 className="mb-1 text-lg font-semibold">Step 3: How others see you</h2>
      <p className="mb-4 text-sm text-text-muted">
        Other students see only this. Your email, phone and roll number are never shown to them.
      </p>
      <MemberPreviewCard preview={share ? previewWithResume : preview} />
      <form action={formAction} noValidate className="mt-4 flex flex-col gap-4">
        <FormStatusMessage state={state} fieldLabels={{}} idPrefix="onb-" />
        {batchMissing ? (
          <Notice tone="warning">
            Your campus admin has not assigned your batch yet. Ask them to add it, then finish here.
          </Notice>
        ) : null}
        <Checkbox
          id="onb-shareResumeWithMembers"
          name="shareResumeWithMembers"
          label="Share my resume link with other students"
          hint="Off by default. Campus admins can always see it."
          checked={share}
          onChange={(e) => setShare(e.target.checked)}
        />
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton loadingText="Finishing…">Finish and open the portal</SubmitButton>
          <Link href="/app/onboarding?step=2" className="text-sm underline">
            Back
          </Link>
        </div>
      </form>
    </section>
  );
}
