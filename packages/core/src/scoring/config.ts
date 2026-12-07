import { z } from "zod";

const share = z.number().finite().min(0).max(1);
const positive = z.number().finite().positive();
const weight = z.number().finite().min(0).max(100);

const sharesTotalOne = (keys: readonly string[]) => (value: object) => {
  const numeric = value as Record<string, unknown>;
  return (
    Math.abs(
      keys.reduce(
        (total, key) => total + (typeof numeric[key] === "number" ? numeric[key] : 0),
        0,
      ) - 1,
    ) <= 0.0001
  );
};

const ratingBandsSchema = z.strictObject({
  leetcode: z.tuple([z.number().finite(), z.number().finite()]),
  codeforces: z.tuple([z.number().finite(), z.number().finite()]),
  codechef: z.tuple([z.number().finite(), z.number().finite()]),
});

export const scoringConfigSchema = z.strictObject({
  weights: z
    .strictObject({
      academics: weight,
      dsa: weight,
      projectsGithub: weight,
      openSource: weight,
      hackathons: weight,
    })
    .refine(
      (value) => Object.values(value).reduce((total, current) => total + current, 0) === 100,
      "Weights must total exactly 100.",
    ),
  academics: z.strictObject({
    /** Academics use the mean SGPA across published semesters; no other marks are kept. */
    sgpaMax: positive,
  }),
  dsa: z
    .strictObject({
      problemShare: share,
      ratingShare: share,
      points: z.strictObject({ easy: positive, medium: positive, hard: positive, gfg: positive }),
      fullPoints: positive,
      ratingBands: ratingBandsSchema,
      ratingField: z.enum(["current", "max"]),
    })
    .refine(sharesTotalOne(["problemShare", "ratingShare"]), "DSA shares must total 1.")
    .refine(
      (value) => Object.values(value.ratingBands).every(([low, high]) => low < high),
      "Each rating band must have a low value below its high value.",
    ),
  projectsGithub: z
    .strictObject({
      projectsShare: share,
      githubShare: share,
      bestN: z.number().int().positive().max(100),
      perProject: z
        .strictObject({ mentorRating: share, liveLink: share, realUsers: share })
        .refine(
          sharesTotalOne(["mentorRating", "liveLink", "realUsers"]),
          "Per-project shares must total 1.",
        ),
      mentorRatingMax: positive,
      contributionsForFull: positive,
      contributionsWindowDays: z.literal(365),
    })
    .refine(sharesTotalOne(["projectsShare", "githubShare"]), "Project shares must total 1."),
  openSource: z.strictObject({
    mergedExternalPrsForFull: positive,
    programFullMarks: z.array(z.string().trim().min(1).max(100)).min(1).max(100),
  }),
  hackathons: z.strictObject({
    levels: z.strictObject({
      college: positive,
      state: positive,
      national: positive,
      international: positive,
    }),
    results: z.strictObject({ participant: positive, finalist: positive, winner: positive }),
    pointsForFull: positive,
  }),
  thresholds: z
    .strictObject({
      ready: z.number().finite().min(0).max(100),
      almost: z.number().finite().min(0).max(100),
    })
    .refine((value) => value.ready > value.almost, "Ready threshold must exceed Almost threshold."),
  staleness: z.strictObject({
    apiHours: z.number().finite().positive(),
    manualDays: z.number().finite().positive(),
  }),
});

export type ScoringConfig = z.output<typeof scoringConfigSchema>;

export const DEFAULT_SCORING_CONFIG_V1: ScoringConfig = scoringConfigSchema.parse({
  weights: {
    academics: 20,
    dsa: 30,
    projectsGithub: 25,
    openSource: 15,
    hackathons: 10,
  },
  academics: { sgpaMax: 10 },
  dsa: {
    problemShare: 0.6,
    ratingShare: 0.4,
    points: { easy: 1, medium: 2, hard: 3, gfg: 0.5 },
    fullPoints: 400,
    ratingBands: { leetcode: [1500, 1850], codeforces: [800, 1600], codechef: [1000, 1800] },
    ratingField: "current",
  },
  projectsGithub: {
    projectsShare: 0.7,
    githubShare: 0.3,
    bestN: 3,
    // No mentor approval step: projects score on a live link and evidence of real users.
    perProject: { mentorRating: 0, liveLink: 0.5, realUsers: 0.5 },
    mentorRatingMax: 5,
    contributionsForFull: 300,
    contributionsWindowDays: 365,
  },
  openSource: {
    mergedExternalPrsForFull: 5,
    programFullMarks: ["gsoc", "lfx", "outreachy", "mlh_fellowship"],
  },
  hackathons: {
    levels: { college: 1, state: 2, national: 3, international: 4 },
    results: { participant: 1, finalist: 2, winner: 3 },
    pointsForFull: 12,
  },
  thresholds: { ready: 70, almost: 50 },
  staleness: { apiHours: 72, manualDays: 45 },
});
