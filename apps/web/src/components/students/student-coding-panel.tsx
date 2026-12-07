import type { StudentCodingCard } from "@campus-msot/core/dal";

import { DataStateBadge } from "@/components/ui/data-state-badge";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { formatAbsolute } from "@/lib/format-time";

const platformLabels: Readonly<Record<StudentCodingCard["platform"], string>> = {
  leetcode: "LeetCode",
  codeforces: "Codeforces",
  codechef: "CodeChef",
  gfg: "GeeksforGeeks",
  hackerrank: "HackerRank",
};

const value = (entry: number | string | null): string =>
  entry === null ? "Not available" : String(entry);

function fields(card: StudentCodingCard): readonly (readonly [string, string])[] {
  if (card.platform === "leetcode")
    return [
      ["Solved", value(card.solvedTotal)],
      [
        "Easy / Medium / Hard",
        [card.solvedEasy, card.solvedMedium, card.solvedHard].map(value).join(" / "),
      ],
      ["Problem points", value(card.problemPoints)],
      ["Contest rating", value(card.rating)],
      ["Contests", value(card.contestsCount)],
      ["Badge", value(card.rankTitle)],
      ["Streak", value(card.streakCurrent)],
    ];
  if (card.platform === "codeforces")
    return [
      ["Rating", value(card.rating)],
      ["Max rating", value(card.maxRating)],
      ["Rank title", value(card.rankTitle)],
      ["Solved", value(card.solvedTotal)],
      ["Contests", value(card.contestsCount)],
    ];
  if (card.platform === "codechef")
    return [
      ["Rating", value(card.rating)],
      ["Highest rating", value(card.maxRating)],
      ["Stars", card.stars === null ? "Not available" : `${card.stars} ★`],
      ["Solved", value(card.solvedTotal)],
      ["Contests", value(card.contestsCount)],
    ];
  return [["Solved", value(card.solvedTotal)]];
}

export function StudentCodingPanel({ cards }: { readonly cards: readonly StudentCodingCard[] }) {
  return (
    <section aria-label="Coding platform statistics" className="grid gap-4 lg:grid-cols-2">
      {cards.map((card) => (
        <article
          key={card.platform}
          className="rounded-card border border-border-subtle bg-card-bg p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold">{platformLabels[card.platform]}</h2>
              <p className="text-sm text-text-muted">{card.handle ?? "Not linked"}</p>
            </div>
            <DataStateBadge
              state={card.state}
              reason={card.failureReason ?? undefined}
              at={card.asOf}
              size="sm"
            />
          </div>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            {fields(card).map(([label, entry]) => (
              <div key={label}>
                <dt className="text-text-muted">{label}</dt>
                <dd className="font-medium tabular-nums">{entry}</dd>
              </div>
            ))}
            <div>
              <dt className="text-text-muted">Source</dt>
              <dd className="font-medium">
                {card.source === "api"
                  ? "Platform API"
                  : card.source === "manual"
                    ? "Manual verification"
                    : "Not available"}
              </dd>
            </div>
            <div>
              <dt className="text-text-muted">Verified by</dt>
              <dd className="font-medium">{card.verifiedByName ?? "Not available"}</dd>
            </div>
            <div>
              <dt className="text-text-muted">As of</dt>
              <dd className="font-medium">
                {card.asOf ? formatAbsolute(card.asOf) : "Not available"}
              </dd>
            </div>
          </dl>
          {card.profileUrl ? (
            <p className="mt-4 text-sm">
              <SafeExternalLink href={card.profileUrl}>Open public profile</SafeExternalLink>
            </p>
          ) : null}
        </article>
      ))}
    </section>
  );
}
