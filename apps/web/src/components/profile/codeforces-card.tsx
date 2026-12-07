"use client";

import { useActionState } from "react";

import type { CodeforcesCardData } from "@campus-msot/core/sync";

import { DataStateBadge } from "@/components/ui/data-state-badge";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import {
  resyncOwnCodeforcesFormAction,
  resyncStudentCodeforcesFormAction,
} from "@/lib/codeforces-actions";
import { initialFormState } from "@/lib/form-state";

interface CodeforcesResyncProps {
  readonly mode: "self" | "admin" | "hq";
  readonly studentId: string;
}
export function CodeforcesResync({ mode, studentId }: CodeforcesResyncProps) {
  const [state, action] = useActionState(
    mode === "self" ? resyncOwnCodeforcesFormAction : resyncStudentCodeforcesFormAction,
    initialFormState,
  );
  return (
    <form action={action} className="mt-4 flex flex-col items-start gap-2">
      {mode !== "self" ? (
        <>
          <input type="hidden" name="studentId" value={studentId} />
          <input type="hidden" name="zone" value={mode} />
        </>
      ) : null}
      <FormStatusMessage state={state} fieldLabels={{}} />
      <SubmitButton variant="secondary" size="sm" loadingText="Queueing…">
        Resync now
      </SubmitButton>
      <p className="text-xs text-text-muted">
        {mode === "self"
          ? "Up to 3 requests per hour."
          : "Up to 10 requests per hour across your students."}
      </p>
    </form>
  );
}
interface CodeforcesCardProps {
  readonly data: CodeforcesCardData;
}
export function CodeforcesCard({ data }: CodeforcesCardProps) {
  const metrics = data.metrics;
  const fields: readonly (readonly [string, string | number | null | undefined])[] = [
    ["Rating", metrics?.rating],
    ["Max rating", metrics?.maxRating],
    ["Rank title", metrics?.rankTitle],
    ["Max rank title", metrics?.maxRankTitle],
    ["Solved", metrics?.solvedTotal],
    ["Contests", metrics?.contestsCount],
    ["Last contest Δ", metrics?.lastContestDelta],
  ];
  return (
    <section
      aria-labelledby="codeforces-heading"
      data-testid="codeforces-card"
      className="rounded-card border border-border-subtle bg-card-bg p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="codeforces-heading" className="text-lg font-semibold">
          Codeforces
        </h2>
        <DataStateBadge
          state={data.state}
          at={data.lastSuccessAt}
          reason={data.failureReason ?? undefined}
        />
      </div>
      {data.handle && data.url ? (
        <>
          <SafeExternalLink href={data.url}>{data.handle}</SafeExternalLink>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
            {fields.map(([label, value]) => (
              <div key={label}>
                <dt className="text-text-muted">{label}</dt>
                <dd>{value ?? "Not available"}</dd>
              </div>
            ))}
          </dl>
          <CodeforcesResync mode="self" studentId={data.studentId} />
        </>
      ) : (
        <p className="mt-3 text-sm text-text-muted">
          Add your Codeforces handle below to sync your stats.
        </p>
      )}
    </section>
  );
}
