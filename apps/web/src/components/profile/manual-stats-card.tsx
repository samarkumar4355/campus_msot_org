"use client";

import { useActionState } from "react";

import type { ManualStatPayload, OwnManualStatsItem } from "@campus-msot/core/manual-stats";

import { Input } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";
import { submitManualStatsFormAction } from "@/lib/manual-stats-actions";

interface ManualStatsCardProps {
  readonly accounts: readonly OwnManualStatsItem[];
}

const labels = {
  leetcode: "LeetCode",
  codechef: "CodeChef",
  gfg: "GeeksforGeeks",
} as const;

function payloadEntries(
  payload: ManualStatPayload,
): readonly (readonly [string, string | number])[] {
  return Object.entries(payload)
    .filter(([key]) => key !== "platform")
    .map(([key, value]) => [
      key.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase()),
      value,
    ]);
}

function StatsForm({ account }: { readonly account: OwnManualStatsItem }) {
  const [state, action] = useActionState(submitManualStatsFormAction, initialFormState);
  const value = (name: string, fallback: string | number | undefined): string | number =>
    submittedValue(state, name) ?? fallback ?? "";
  const prefix = `${account.platform}-stats-`;
  const common = {
    min: 0,
    step: 1,
  } as const;
  return (
    <form action={action} noValidate className="mt-4 space-y-4">
      <input type="hidden" name="platform" value={account.platform} />
      <FormStatusMessage
        state={state}
        idPrefix={prefix}
        fieldLabels={{
          easy: "Easy solved",
          medium: "Medium solved",
          hard: "Hard solved",
          contestRating: "Contest rating",
          contestsAttended: "Contests attended",
          badge: "Badge",
          rating: "Rating",
          highest: "Highest rating",
          contests: "Contests",
          solved: "Solved",
          stars: "Stars",
        }}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {account.platform === "leetcode" ? (
          <>
            <Input
              id={`${prefix}easy`}
              name="easy"
              type="number"
              label="Easy solved"
              {...common}
              defaultValue={value(
                "easy",
                account.pending?.platform === "leetcode" ? account.pending.easy : 0,
              )}
              error={fieldError(state, "easy")}
            />
            <Input
              id={`${prefix}medium`}
              name="medium"
              type="number"
              label="Medium solved"
              {...common}
              defaultValue={value(
                "medium",
                account.pending?.platform === "leetcode" ? account.pending.medium : 0,
              )}
              error={fieldError(state, "medium")}
            />
            <Input
              id={`${prefix}hard`}
              name="hard"
              type="number"
              label="Hard solved"
              {...common}
              defaultValue={value(
                "hard",
                account.pending?.platform === "leetcode" ? account.pending.hard : 0,
              )}
              error={fieldError(state, "hard")}
            />
            <Input
              id={`${prefix}contestRating`}
              name="contestRating"
              type="number"
              label="Contest rating (optional)"
              {...common}
              defaultValue={value(
                "contestRating",
                account.pending?.platform === "leetcode"
                  ? account.pending.contestRating
                  : undefined,
              )}
              error={fieldError(state, "contestRating")}
            />
            <Input
              id={`${prefix}contestsAttended`}
              name="contestsAttended"
              type="number"
              label="Contests attended (optional)"
              {...common}
              defaultValue={value(
                "contestsAttended",
                account.pending?.platform === "leetcode"
                  ? account.pending.contestsAttended
                  : undefined,
              )}
              error={fieldError(state, "contestsAttended")}
            />
            <Input
              id={`${prefix}badge`}
              name="badge"
              label="Badge (optional)"
              maxLength={100}
              defaultValue={value(
                "badge",
                account.pending?.platform === "leetcode" ? account.pending.badge : undefined,
              )}
              error={fieldError(state, "badge")}
            />
          </>
        ) : null}
        {account.platform === "codechef" ? (
          <>
            <Input
              id={`${prefix}rating`}
              name="rating"
              type="number"
              label="Rating"
              {...common}
              defaultValue={value(
                "rating",
                account.pending?.platform === "codechef" ? account.pending.rating : 0,
              )}
              error={fieldError(state, "rating")}
            />
            <Input
              id={`${prefix}highest`}
              name="highest"
              type="number"
              label="Highest rating"
              {...common}
              defaultValue={value(
                "highest",
                account.pending?.platform === "codechef" ? account.pending.highest : 0,
              )}
              error={fieldError(state, "highest")}
            />
            <Input
              id={`${prefix}contests`}
              name="contests"
              type="number"
              label="Contests"
              {...common}
              defaultValue={value(
                "contests",
                account.pending?.platform === "codechef" ? account.pending.contests : 0,
              )}
              error={fieldError(state, "contests")}
            />
            <Input
              id={`${prefix}solved`}
              name="solved"
              type="number"
              label="Solved"
              {...common}
              defaultValue={value(
                "solved",
                account.pending?.platform === "codechef" ? account.pending.solved : 0,
              )}
              error={fieldError(state, "solved")}
            />
            <Input
              id={`${prefix}stars`}
              name="stars"
              type="number"
              label="Stars (self-reported)"
              min={0}
              max={7}
              step={1}
              defaultValue={value(
                "stars",
                account.pending?.platform === "codechef" ? account.pending.stars : 0,
              )}
              error={fieldError(state, "stars")}
              hint="Not derived from rating; CodeChef bands have not been verified for configuration."
            />
          </>
        ) : null}
        {account.platform === "gfg" ? (
          <Input
            id={`${prefix}solved`}
            name="solved"
            type="number"
            label="Solved"
            {...common}
            defaultValue={value(
              "solved",
              account.pending?.platform === "gfg" ? account.pending.solved : 0,
            )}
            error={fieldError(state, "solved")}
          />
        ) : null}
      </div>
      <SubmitButton loadingText="Submitting…">
        {account.pending ? "Update pending stats" : "Submit stats"}
      </SubmitButton>
    </form>
  );
}

export function ManualStatsCard({ accounts }: ManualStatsCardProps) {
  return (
    <section
      id="manual-platform-stats"
      aria-labelledby="manual-platform-stats-heading"
      className="scroll-mt-6 rounded-card border border-border-subtle bg-card-bg p-5"
    >
      <h2 id="manual-platform-stats-heading" className="text-lg font-semibold">
        Platform stats
      </h2>
      <p className="mt-1 text-sm text-text-muted">
        Submit stats from your linked profiles. They are self-reported and count towards your
        readiness and the leaderboards straight away.
      </p>
      {accounts.length ? (
        <div className="mt-5 space-y-6">
          {accounts.map((account) => (
            <article
              key={account.accountId}
              className="border-t border-border-subtle pt-5 first:border-t-0 first:pt-0"
            >
              <h3 className="font-semibold">{labels[account.platform]}</h3>
              <SafeExternalLink href={account.profileUrl}>{account.handle}</SafeExternalLink>
              {account.pending ? (
                <div className="mt-3 rounded-control border border-warning-border bg-warning-bg p-3 text-sm">
                  <p className="font-medium">Self-reported · pending</p>
                  <dl className="mt-2 grid gap-2 sm:grid-cols-3">
                    {payloadEntries(account.pending).map(([label, entryValue]) => (
                      <div key={label}>
                        <dt className="text-text-muted">{label}</dt>
                        <dd>{entryValue}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : null}
              <StatsForm account={account} />
            </article>
          ))}
        </div>
      ) : (
        <p className="mt-4 text-sm text-text-muted">
          Link LeetCode, CodeChef, or GeeksforGeeks below before submitting stats.
        </p>
      )}
    </section>
  );
}
