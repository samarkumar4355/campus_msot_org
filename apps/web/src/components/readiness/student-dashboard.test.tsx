import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { READINESS_AREAS, type StudentReadinessView } from "@campus-msot/core/scoring";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { AreaBar } from "./area-bar";
import { ScoreRing } from "./score-ring";
import { nextStepHref, StudentDashboard } from "./student-dashboard";

describe("readiness visuals", () => {
  it("provides text equivalents for a score and a cohort marker", async () => {
    const { container } = render(
      <>
        <ScoreRing score={61.3} label="Readiness score" />
        <AreaBar label="DSA" score={0} max={20} cohortAverage={8.2} />
      </>,
    );
    expect(
      screen.getByRole("img", { name: "Readiness score: 61.3 out of 100" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "DSA: 0.0 of 20.0; cohort average 8.2" }),
    ).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });
  it("shows missing component text, zero marks, and an honest snapshot state", async () => {
    const readiness: StudentReadinessView = {
      score: {
        total: 0,
        category: "Needs Work",
        batchRank: 1,
        batchSize: 1,
        cohortAverage: 0,
        computedAt: new Date(),
        nextSteps: [],
        areas: READINESS_AREAS.map((key) => ({
          key,
          score: 0,
          max: 20,
          cohortAverage: 0,
          explanation: {
            missingReasons: [`No ${key} input yet`],
            components: [
              {
                key: `${key}_input`,
                raw: null,
                normalised: 0,
                marks: 0,
                maxMarks: 4,
                missingReason: `No ${key} input yet`,
              },
            ],
          },
        })),
      },
    };
    const { container } = render(<StudentDashboard readiness={readiness} detail />);
    for (const key of READINESS_AREAS)
      expect(screen.getAllByText(`No ${key} input yet`, { exact: false })).toHaveLength(2);
    expect(screen.getAllByText("0.0 / 4.0")).toHaveLength(5);
    expect(
      screen.getByText(
        "No snapshot yet. Your quarterly history will appear here after HQ takes a snapshot.",
      ),
    ).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });
  it.each([
    ["project", "/app/me/work/new?kind=project"],
    ["hackathon", "/app/me/work/new?kind=hackathon"],
    ["github", "/app/me/profile"],
    ["academics", "/app/me/profile"],
  ])("%s links to an existing route", (key, href) => {
    expect(nextStepHref({ key, label: key, potentialGain: 1, actionability: 1, priority: 1 })).toBe(
      href,
    );
  });
});
