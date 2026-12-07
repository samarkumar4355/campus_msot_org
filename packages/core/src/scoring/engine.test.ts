import { describe, expect, it } from "vitest";

import {
  DEFAULT_SCORING_CONFIG_V1,
  computeReadiness,
  scoringAsOfDate,
  scoringConfigSchema,
  type ScoringConfig,
  type ScoringInputs,
} from "./index";

function inputs(overrides: Partial<ScoringInputs> = {}): ScoringInputs {
  return {
    asOf: "2026-12-01",
    year: 2,
    sgpas: [],
    leetcode: { easy: 0, medium: 0, hard: 0, state: "unlinked" },
    gfg: { solved: 0, state: "unlinked" },
    platformRatings: {},
    projects: [],
    github: { state: "unlinked" },
    contributions365d: 0,
    mergedExternalVerified: 0,
    verifiedOssPrograms: [],
    verifiedHackathons: [],
    ...overrides,
  };
}

function config(mutator?: (value: ScoringConfig) => void): ScoringConfig {
  const result = structuredClone(DEFAULT_SCORING_CONFIG_V1);
  mutator?.(result);
  return scoringConfigSchema.parse(result);
}

function academicsOnly(): ScoringConfig {
  return config((value) => {
    value.weights.academics = 100;
    value.weights.dsa = 0;
    value.weights.projectsGithub = 0;
    value.weights.openSource = 0;
    value.weights.hackathons = 0;
  });
}

describe("computeReadiness (SGPA-only academics)", () => {
  it("uses the IST calendar date for the scheduled 02:30 recompute", () => {
    expect(scoringAsOfDate(new Date("2026-12-01T21:00:00.000Z"))).toBe("2026-12-02");
    expect(scoringAsOfDate(new Date("2026-12-01T01:00:00.000Z"))).toBe("2026-12-01");
  });

  it("has exactly five areas whose default weights total 100", () => {
    const result = computeReadiness(inputs(), DEFAULT_SCORING_CONFIG_V1);
    expect(Object.keys(result.areas)).toEqual([
      "academics",
      "dsa",
      "projectsGithub",
      "openSource",
      "hackathons",
    ]);
    expect(Object.values(DEFAULT_SCORING_CONFIG_V1.weights).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("RDY-GOLD-02 matches the worked example", () => {
    const result = computeReadiness(
      inputs({
        sgpas: [8, 8.4],
        leetcode: { easy: 120, medium: 80, hard: 10, state: "manual_verified" },
        platformRatings: {
          leetcode: { current: 1620, max: 1620, state: "manual_verified" },
          codeforces: { current: 1100, max: 1100, state: "api_ok" },
        },
        projects: [
          { mentorRating: 4, liveLinkOk: true, realUsersConfirmed: true },
          { mentorRating: 3, liveLinkOk: true, realUsersConfirmed: false },
        ],
        github: { state: "api_ok" },
        contributions365d: 180,
        mergedExternalVerified: 2,
        verifiedHackathons: [
          { level: "national", result: "finalist" },
          { level: "college", result: "winner" },
        ],
      }),
      DEFAULT_SCORING_CONFIG_V1,
    );

    // Projects score 50% live link + 50% real users (no mentor rating since approvals were removed).
    expect(Object.values(result.areas).map((area) => area.display)).toEqual([
      16.4, 18.5, 13.3, 6, 7.5,
    ]);
    expect(result).toMatchObject({ total: 61.7, category: "Almost" });
  });

  it("scores academics from the mean SGPA across semesters", () => {
    const result = computeReadiness(inputs({ sgpas: [7, 9] }), DEFAULT_SCORING_CONFIG_V1);
    expect(result.areas.academics.display).toBe(16);
    expect(result.areas.academics.explanation.components).toEqual([
      expect.objectContaining({ key: "sgpa", raw: 8, normalised: 0.8 }),
    ]);
  });

  it("reports every missing scoring input as zero with a concrete reason", () => {
    const result = computeReadiness(inputs(), DEFAULT_SCORING_CONFIG_V1);
    expect(Object.values(result.areas).map((area) => area.display)).toEqual([0, 0, 0, 0, 0]);
    expect(result.explanation.areas.academics.missingReasons).toEqual(["No SGPA entered yet"]);
    expect(result.explanation.areas.dsa.missingReasons).toEqual([
      "No verified coding-platform statistics",
      "No verified platform rating",
    ]);
  });

  it("suggests next steps without any assessment-based step", () => {
    const steps = computeReadiness(inputs(), DEFAULT_SCORING_CONFIG_V1).explanation.nextSteps;
    expect(steps.map((step) => step.key)).not.toEqual(
      expect.arrayContaining(["dsa-assessment", "dbms-assessment", "communication"]),
    );
    expect(steps.find((step) => step.key === "academics")).toMatchObject({
      label: "Raise your SGPA next semester",
      potentialGain: 20,
    });
  });

  it("applies the verified GSoC override over PR count", () => {
    const result = computeReadiness(
      inputs({ mergedExternalVerified: 0, verifiedOssPrograms: ["gsoc"] }),
      DEFAULT_SCORING_CONFIG_V1,
    );
    expect(result.areas.openSource.display).toBe(15);
  });

  it("uses configured weights, rather than hard-coded area maxima", () => {
    const changed = config((value) => {
      value.weights.academics = 30;
      value.weights.dsa = 20;
      value.weights.projectsGithub = 25;
      value.weights.openSource = 15;
      value.weights.hackathons = 10;
    });
    const result = computeReadiness(inputs({ sgpas: [7] }), changed);
    expect(result.areas.academics.display).toBe(21);
    expect(result.areas.academics.max).toBe(30);
  });

  it.each([
    [49.9, "Needs Work"],
    [50, "Almost"],
    [69.9, "Almost"],
    [70, "Ready"],
  ] as const)("uses exact category boundary %s", (target, category) => {
    const result = computeReadiness(inputs({ sgpas: [target / 10] }), academicsOnly());
    expect(result.total).toBe(target);
    expect(result.category).toBe(category);
  });

  it("rounds each area half-up before adding the total", () => {
    expect(
      computeReadiness(inputs({ sgpas: [0.005] }), academicsOnly()).areas.academics.display,
    ).toBe(0.1);
  });

  it("validates config totals, shares, bands and thresholds", () => {
    const invalidWeights = structuredClone(DEFAULT_SCORING_CONFIG_V1);
    invalidWeights.weights.academics = 19;
    expect(scoringConfigSchema.safeParse(invalidWeights).success).toBe(false);
    const invalidShares = structuredClone(DEFAULT_SCORING_CONFIG_V1);
    invalidShares.dsa.problemShare = 0.7;
    expect(scoringConfigSchema.safeParse(invalidShares).success).toBe(false);
    const invalidBand = structuredClone(DEFAULT_SCORING_CONFIG_V1);
    invalidBand.dsa.ratingBands.leetcode = [1850, 1500];
    expect(scoringConfigSchema.safeParse(invalidBand).success).toBe(false);
    const invalidThresholds = structuredClone(DEFAULT_SCORING_CONFIG_V1);
    invalidThresholds.thresholds.ready = 50;
    expect(scoringConfigSchema.safeParse(invalidThresholds).success).toBe(false);
    const invalidSgpaMax = structuredClone(DEFAULT_SCORING_CONFIG_V1);
    invalidSgpaMax.academics.sgpaMax = 0;
    expect(scoringConfigSchema.safeParse(invalidSgpaMax).success).toBe(false);
  });

  it("rejects the removed assessment-based config keys", () => {
    expect(
      scoringConfigSchema.safeParse({ ...DEFAULT_SCORING_CONFIG_V1, assessmentMax: { dsa: 100 } })
        .success,
    ).toBe(false);
  });

  it("keeps areas and total bounded and is deterministic across generated valid inputs", () => {
    for (let seed = 0; seed < 100; seed += 1) {
      const generated = inputs({
        sgpas: seed % 3 === 0 ? [] : [((seed * 7) % 11) % 10.01, (seed * 3) % 10],
        leetcode: {
          easy: seed * 100,
          medium: seed * 20,
          hard: seed,
          state: seed % 2 === 0 ? "manual_verified" : "manual_pending",
        },
        github: { state: "api_ok" },
        mergedExternalVerified: seed,
      });
      const first = computeReadiness(generated, DEFAULT_SCORING_CONFIG_V1);
      const second = computeReadiness(structuredClone(generated), DEFAULT_SCORING_CONFIG_V1);
      expect(second).toEqual(first);
      for (const area of Object.values(first.areas)) {
        expect(area.display).toBeGreaterThanOrEqual(0);
        expect(area.display).toBeLessThanOrEqual(area.max);
      }
      expect(first.total).toBeGreaterThanOrEqual(0);
      expect(first.total).toBeLessThanOrEqual(100);
    }
  });
});
