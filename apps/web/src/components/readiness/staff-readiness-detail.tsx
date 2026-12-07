import { StatusChip } from "../ui/status-chip";
import { AreaBar } from "./area-bar";
import { ScoreRing } from "./score-ring";

import type { StaffReadinessDetail } from "@campus-msot/core/scoring";

export interface StaffReadinessDetailProps {
  readonly detail: StaffReadinessDetail;
  readonly hq: boolean;
}

const AREA_LABELS: Readonly<Record<string, string>> = {
  academics: "Academics",
  dsa: "DSA",
  projectsGithub: "Projects & GitHub",
  csFundamentals: "CS fundamentals",
  openSource: "Open source",
  hackathons: "Hackathons",
  communicationAptitude: "Communication & aptitude",
};

export function StaffReadinessDetailPanel({ detail, hq }: StaffReadinessDetailProps) {
  if (!detail.score) return <p>Readiness score has not been computed yet.</p>;
  const score = detail.score;
  return (
    <section aria-label="Readiness breakdown" className="space-y-5">
      <div className="flex flex-wrap items-center gap-5">
        <ScoreRing score={score.total} label="Readiness score" />
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">Readiness</h2>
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
            Cohort rank: {detail.score.batchRank ?? "—"} of {detail.score.batchSize ?? "—"}
          </p>
          <p>
            Campus rank: {detail.campusRank ?? "—"} of {detail.campusSize ?? "—"}
          </p>
          {hq ? (
            <p>
              MSOT rank: {detail.msotRank ?? "—"} of {detail.msotSize ?? "—"}
            </p>
          ) : null}
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {score.areas.map((area) => (
          <div
            key={area.key}
            className="space-y-2 rounded-card border border-border-subtle bg-card-bg p-4"
          >
            <AreaBar
              label={AREA_LABELS[area.key] ?? area.key}
              score={area.score}
              max={area.max}
              cohortAverage={null}
            />
            {area.explanation.missingReasons.length ? (
              <p className="text-sm">Missing: {area.explanation.missingReasons.join("; ")}</p>
            ) : null}
            <details>
              <summary className="cursor-pointer text-sm">Components</summary>
              <ul className="mt-2 space-y-1 text-sm">
                {area.explanation.components.map((component) => (
                  <li key={component.key}>
                    {component.key}: {component.marks.toFixed(1)} / {component.maxMarks.toFixed(1)}
                    {component.missingReason ? ` · ${component.missingReason}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        ))}
      </div>
    </section>
  );
}
