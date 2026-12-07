"use client";

import { useState } from "react";

import {
  normalizePlatformHandle,
  PLATFORM_LABELS,
  type ProfileHandlePlatform,
} from "@campus-msot/core/profiles";

import type { OwnProfileSnapshot } from "@campus-msot/core/dal";

import { Input } from "@/components/ui/fields";
import { fieldError, submittedValue, type FormState } from "@/lib/form-state";

export function RosterCard({ snapshot }: { readonly snapshot: OwnProfileSnapshot }) {
  const r = snapshot.roster;
  return (
    <section
      aria-labelledby="roster-heading"
      className="rounded-card border border-border-subtle bg-card-bg p-5"
    >
      <h2 id="roster-heading" className="mb-1 text-lg font-semibold">
        Your roster details
      </h2>
      <p className="mb-3 text-sm text-text-muted">
        These come from your campus roster. Contact your campus admin to change them.
      </p>
      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {[
          ["Name", r.fullName],
          ["Roll number", r.rollNo],
          ["Official email", r.officialEmail],
          ["Campus", r.campusLabel],
          ["Batch", r.batchLabel ?? "Not assigned yet"],
          ["Section", r.sectionCode ?? "—"],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-text-muted">{label}</dt>
            <dd className="font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Live normalisation feedback (the server normalises again on save). */
export function HandleField({
  state,
  platform,
  initial,
  required,
}: {
  readonly state: FormState;
  readonly platform: ProfileHandlePlatform;
  readonly initial: string;
  readonly required?: boolean;
}) {
  const [value, setValue] = useState(submittedValue(state, platform) ?? initial);
  const preview = value.trim() ? normalizePlatformHandle(platform, value) : null;
  return (
    <Input
      className="min-w-0 [overflow-wrap:anywhere]"
      id={`onb-${platform}`}
      name={platform}
      label={PLATFORM_LABELS[platform]}
      required={required}
      maxLength={300}
      autoComplete="off"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      error={fieldError(state, platform)}
      hint={
        preview
          ? preview.ok
            ? `✓ ${preview.value.url}`
            : preview.error.message
          : "Your username or profile link."
      }
    />
  );
}
