import Link from "next/link";

import { StatusChip } from "../ui/status-chip";
import { AreaBar } from "./area-bar";
import { ScoreRing } from "./score-ring";

import type {
  ReadinessArea,
  NextStep,
  StudentReadinessView,
  StudentSnapshotHistory,
} from "@campus-msot/core/scoring";

const AREA_LABELS: Readonly<Record<ReadinessArea, string>> = {
  academics: "Academics (SGPA)",
  dsa: "DSA",
  projectsGithub: "Projects & GitHub",
  openSource: "Open source",
  hackathons: "Hackathons",
};

export function nextStepHref(step: NextStep): string {
  switch (step.key) {
    case "project":
      return "/app/me/work/new?kind=project";
    case "hackathon":
      return "/app/me/work/new?kind=hackathon";
    case "github":
      return "/app/me/profile";
    case "academics":
      return "/app/me/profile";
    default:
      return "/app/me/readiness";
  }
}

export interface StudentDashboardProps {
  readonly readiness: StudentReadinessView;
  readonly snapshots?: StudentSnapshotHistory;
  readonly detail?: boolean;
}

export function StudentDashboard({ readiness, snapshots, detail = false }: StudentDashboardProps) {
  const score = readiness.score;
  return (
    <div className="flex flex-col gap-6">
      {score ? (
        <>
          <section
            aria-labelledby="score-heading"
            className="flex flex-wrap items-center gap-6 rounded-card border border-border-subtle bg-card-bg p-5"
          >
            <ScoreRing score={score.total} label="Readiness score" />
            <div className="space-y-2">
              <h2 id="score-heading" className="text-xl font-semibold">
                Your readiness
              </h2>
              <StatusChip
                tone={
                  score.category === "Ready"
                    ? "ready"
                    : score.category === "Almost"
                      ? "almost"
                      : "needs-work"
                }
              >
                {score.category}
              </StatusChip>
              <p>
                {score.batchRank && score.batchSize
                  ? `Rank #${score.batchRank} of ${score.batchSize} in your cohort`
                  : "Cohort rank updating"}
              </p>
              <p className="text-sm text-text-muted">
                {score.cohortAverage === null
                  ? "Cohort average unavailable"
                  : `Cohort average ${score.cohortAverage.toFixed(1)} out of 100`}
              </p>
              {snapshots?.timeline.length ? (
                <p className="text-sm text-text-muted">
                  {snapshots.currentDelta === null
                    ? "No current delta available"
                    : `Change since ${snapshots.timeline[0]?.label}: ${snapshots.currentDelta >= 0 ? "+" : ""}${snapshots.currentDelta.toFixed(1)} points`}
                  {snapshots.scoringRulesChanged ? " · scoring rules changed" : ""}
                </p>
              ) : (
                <p className="text-sm text-text-muted">No snapshot yet</p>
              )}
            </div>
          </section>
          <section aria-labelledby="areas-heading" className="space-y-4">
            <h2 id="areas-heading" className="text-xl font-semibold">
              Seven-area breakdown
            </h2>
            {score.areas.map((area) => (
              <details
                key={area.key}
                className="rounded-card border border-border-subtle bg-card-bg p-4"
              >
                <summary className="cursor-pointer list-none">
                  <AreaBar
                    label={AREA_LABELS[area.key]}
                    score={area.score}
                    max={area.max}
                    cohortAverage={area.cohortAverage}
                  />
                </summary>
                <div className="mt-4 border-t border-border-subtle pt-3">
                  {area.explanation.missingReasons.map((reason) => (
                    <p key={reason} className="text-sm text-warning-fg">
                      {reason}
                    </p>
                  ))}
                  {detail ? (
                    <div
                      className="mt-2 overflow-x-auto"
                      role="region"
                      aria-label={`${AREA_LABELS[area.key]} component table`}
                      tabIndex={0}
                    >
                      <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
                        <thead>
                          <tr className="border-b border-border-subtle">
                            <th scope="col" className="p-2">
                              Component
                            </th>
                            <th scope="col" className="p-2">
                              Raw input
                            </th>
                            <th scope="col" className="p-2">
                              Normalised
                            </th>
                            <th scope="col" className="p-2">
                              Marks
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {area.explanation.components.map((component) => (
                            <tr key={component.key} className="border-b border-border-subtle">
                              <th scope="row" className="p-2 font-medium">
                                {component.key.replaceAll("_", " ")}
                              </th>
                              <td className="p-2">
                                {component.missingReason ??
                                  (component.raw === null ? "Missing" : String(component.raw))}
                              </td>
                              <td className="p-2 tabular-nums">
                                {component.normalised.toFixed(2)}
                              </td>
                              <td className="p-2 tabular-nums">
                                {component.marks.toFixed(1)} / {component.maxMarks.toFixed(1)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <ul className="mt-2 space-y-2 text-sm">
                      {area.explanation.components.map((component) => (
                        <li key={component.key} className="flex flex-wrap justify-between gap-2">
                          <span>
                            {component.key.replaceAll("_", " ")}:{" "}
                            {component.missingReason ??
                              (component.raw === null ? "Missing" : String(component.raw))}
                          </span>
                          <span className="tabular-nums">
                            {component.marks.toFixed(1)} / {component.maxMarks.toFixed(1)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </details>
            ))}
          </section>
          {!detail ? (
            <section aria-labelledby="next-heading" className="space-y-3">
              <h2 id="next-heading" className="text-xl font-semibold">
                Where you can gain the most
              </h2>
              {score.nextSteps.length ? (
                <ul className="grid gap-3 sm:grid-cols-3">
                  {score.nextSteps.map((step) => (
                    <li
                      key={step.key}
                      className="rounded-card border border-border-subtle bg-card-bg p-4"
                    >
                      <Link href={nextStepHref(step)} className="text-accent-text underline">
                        {step.label}
                      </Link>
                      <p className="mt-2 text-sm">Up to +{step.potentialGain.toFixed(1)}</p>
                      {step.key === "academics" ? (
                        <p className="text-xs text-text-muted">
                          SGPA is entered by your campus manager after results are published.
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No suggested steps right now.</p>
              )}
            </section>
          ) : null}
        </>
      ) : (
        <section className="rounded-card border border-border-subtle bg-card-bg p-5">
          <h2 className="text-xl font-semibold">No readiness score yet</h2>
          <p className="text-sm text-text-muted">
            Scores appear after your account and active enrolment are included in a recomputation.
            No snapshot yet.
          </p>
        </section>
      )}
      {detail ? (
        <section
          aria-labelledby="snapshot-heading"
          className="rounded-card border border-border-subtle bg-card-bg p-4"
        >
          <h2 id="snapshot-heading" className="text-xl font-semibold">
            Snapshot timeline
          </h2>
          {snapshots?.timeline.length ? (
            <ol className="mt-3 space-y-3">
              {snapshots.timeline.map((point, index) => (
                <li key={point.label} className="rounded border border-border-subtle p-3">
                  <details>
                    <summary className="cursor-pointer font-medium">
                      {point.label} · {point.total.toFixed(1)} / 100 ·{" "}
                      {point.deltaFromPrevious === null
                        ? "First snapshot"
                        : `${point.deltaFromPrevious >= 0 ? "+" : ""}${point.deltaFromPrevious.toFixed(1)} since previous`}
                    </summary>
                    <p className="mt-2 text-sm">
                      Cohort rank:{" "}
                      {point.batchRank && point.batchSize
                        ? `#${point.batchRank} of ${point.batchSize}`
                        : "unavailable"}
                    </p>
                    {point.scoringRulesChanged ? (
                      <p className="text-sm">Scoring rules changed.</p>
                    ) : null}
                    <ul className="mt-2 space-y-1 text-sm">
                      {(Object.keys(AREA_LABELS) as ReadinessArea[]).map((area) => {
                        const previous = snapshots.timeline[index + 1];
                        const delta = previous
                          ? point.areaScores[area] - previous.areaScores[area]
                          : null;
                        return (
                          <li key={area}>
                            {AREA_LABELS[area]}: {point.areaScores[area].toFixed(1)}
                            {delta === null ? "" : ` (${delta >= 0 ? "+" : ""}${delta.toFixed(1)})`}
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-2 text-sm text-text-muted">
              No snapshot yet. Your quarterly history will appear here after HQ takes a snapshot.
            </p>
          )}
        </section>
      ) : (
        <Link href="/app/me/readiness" className="text-accent-text underline">
          View full readiness details
        </Link>
      )}
    </div>
  );
}
