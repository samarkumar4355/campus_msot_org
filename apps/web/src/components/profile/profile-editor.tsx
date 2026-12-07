"use client";

import { useActionState } from "react";

import type { OwnProfileSnapshot } from "@campus-msot/core/dal";

import { GithubVerification } from "@/components/profile/github-verification";
import { HandleField, RosterCard } from "@/components/profile/profile-fields";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";
import { saveProfileFormAction } from "@/lib/profile-actions";

interface ProfileEditorProps {
  readonly snapshot: OwnProfileSnapshot;
}

export function ProfileEditor({ snapshot }: ProfileEditorProps) {
  const [state, formAction] = useActionState(saveProfileFormAction, initialFormState);
  const text = (name: string, value: string | null): string =>
    submittedValue(state, name) ?? value ?? "";
  const sectionClasses =
    "flex min-w-0 flex-col gap-4 rounded-card border border-border-subtle bg-card-bg p-5";
  return (
    <>
      <RosterCard snapshot={snapshot} />
      <GithubVerification
        verified={snapshot.handles.find((h) => h.platform === "github")?.ownershipVerified === true}
        login={snapshot.handles.find((h) => h.platform === "github")?.handle}
        returnPath="/app/me/profile"
      />
      <section className={sectionClasses} aria-labelledby="managed-heading">
        <h2 id="managed-heading" className="text-lg font-semibold">
          Managed by your campus
        </h2>
        <p className="text-sm text-text-muted">Contact your campus admin to change these fields.</p>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {["Academic data", "Admin role", "Review state", "Mentor rating"].map((label) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="text-text-muted">Read-only · Not available yet</dd>
            </div>
          ))}
        </dl>
      </section>
      <form action={formAction} noValidate className="flex min-w-0 flex-col gap-6">
        <FormStatusMessage
          state={state}
          fieldLabels={{
            github: "GitHub",
            linkedin: "LinkedIn",
            resumeUrl: "Resume URL",
            leetcode: "LeetCode",
            codeforces: "Codeforces",
            codechef: "CodeChef",
            gfg: "GeeksforGeeks",
            hackerrank: "HackerRank",
            bio: "Bio",
            skills: "Skills",
            interests: "Interests",
            track: "Track",
            phone: "Phone",
            portfolioUrl: "Portfolio",
            otherLinks: "Other links",
          }}
          idPrefix="onb-"
        />
        <section className={sectionClasses} aria-labelledby="about-heading">
          <h2 id="about-heading" className="text-xl font-semibold">
            About
          </h2>
          <Textarea
            id="onb-bio"
            name="bio"
            label="Bio"
            maxLength={600}
            rows={4}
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
            hint="Separate with commas, up to 30 skills."
          />
          <Input
            id="onb-interests"
            name="interests"
            label="Interests"
            defaultValue={text("interests", snapshot.profile.interests.join(", "))}
            error={fieldError(state, "interests")}
            hint="Separate with commas."
          />
          {snapshot.trackOptions ? (
            <Select
              id="onb-track"
              name="track"
              label="Track"
              placeholder="No track"
              options={snapshot.trackOptions.map((track) => ({ value: track, label: track }))}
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
            hint="Never shown to other students."
          />
        </section>
        <section className={sectionClasses} aria-labelledby="links-heading">
          <h2 id="links-heading" className="text-xl font-semibold">
            Links
          </h2>
          <p className="text-sm text-text-muted">
            GitHub, LinkedIn, resume and LeetCode are required. Optional platforms can be added or
            removed at any time.
          </p>
          <div className="grid min-w-0 gap-4 [overflow-wrap:anywhere] [&>div]:min-w-0 sm:grid-cols-2">
            {(
              [
                "github",
                "linkedin",
                "leetcode",
                "codeforces",
                "codechef",
                "gfg",
                "hackerrank",
              ] as const
            ).map((platform) => (
              <HandleField
                key={platform}
                state={state}
                platform={platform}
                initial={snapshot.handles.find((handle) => handle.platform === platform)?.url ?? ""}
                required={
                  platform === "github" || platform === "linkedin" || platform === "leetcode"
                }
              />
            ))}
            <Input
              id="onb-resumeUrl"
              name="resumeUrl"
              label="Resume URL"
              type="url"
              inputMode="url"
              required
              maxLength={2048}
              defaultValue={text("resumeUrl", snapshot.profile.resumeUrl)}
              error={fieldError(state, "resumeUrl")}
              hint="An https:// share link. Google Drive, OneDrive and Dropbox are suggested. No file upload is needed."
            />
            <Input
              id="onb-portfolioUrl"
              name="portfolioUrl"
              label="Portfolio"
              type="url"
              inputMode="url"
              maxLength={2048}
              defaultValue={text("portfolioUrl", snapshot.profile.portfolioUrl)}
              error={fieldError(state, "portfolioUrl")}
              hint="Optional https:// link."
            />
          </div>
          <p className="text-sm text-text-muted">
            GitHub ownership is unverified. Ownership verification will be available later.
          </p>
          <Textarea
            id="onb-otherLinks"
            name="otherLinks"
            label="Other links"
            rows={4}
            defaultValue={text(
              "otherLinks",
              snapshot.profile.otherLinks.map((link) => `${link.label} | ${link.url}`).join("\n"),
            )}
            error={fieldError(state, "otherLinks")}
            hint="Up to 5 links, one per line: Label | https://example.com"
          />
        </section>
        <section className={sectionClasses} aria-labelledby="sharing-heading">
          <h2 id="sharing-heading" className="text-xl font-semibold">
            Sharing
          </h2>
          <Checkbox
            id="onb-shareResumeWithMembers"
            name="shareResumeWithMembers"
            label="Share my resume link with other students"
            defaultChecked={
              state.status === "error"
                ? state.values.shareResumeWithMembers === "on"
                : snapshot.profile.shareResumeWithMembers
            }
            hint="Off by default. Your email, phone and roll number are never included in the member preview."
          />
        </section>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton loadingText="Saving…">Save profile</SubmitButton>
          <a href="#member-preview" className="text-sm underline">
            Preview saved profile
          </a>
          <p className="text-sm text-text-muted">Up to 30 profile saves per hour.</p>
        </div>
      </form>
    </>
  );
}
