import { z } from "zod";

const count = z.number().int().min(0).max(10_000_000);
const rating = z.number().int().min(0).max(100_000);
const optionalText = z.string().trim().min(1).max(100).optional();

export const leetcodeManualStatsSchema = z.strictObject({
  platform: z.literal("leetcode"),
  easy: count,
  medium: count,
  hard: count,
  contestRating: rating.optional(),
  contestsAttended: count.optional(),
  badge: optionalText,
});

export const codechefManualStatsSchema = z
  .strictObject({
    platform: z.literal("codechef"),
    rating,
    highest: rating,
    contests: count,
    solved: count,
    stars: z.number().int().min(0).max(7),
  })
  .refine((value) => value.highest >= value.rating, {
    path: ["highest"],
    message: "Highest rating must be at least the current rating.",
  });

export const gfgManualStatsSchema = z.strictObject({
  platform: z.literal("gfg"),
  solved: count,
});

export const manualStatPayloadSchema = z.discriminatedUnion("platform", [
  leetcodeManualStatsSchema,
  codechefManualStatsSchema,
  gfgManualStatsSchema,
]);

export const submitManualStatsSchema = manualStatPayloadSchema;

export const reviewManualStatsSchema = z
  .strictObject({
    id: z.uuid(),
    version: z.literal(1),
    decision: z.enum(["verified", "rejected"]),
    studentReason: z.string().trim().min(1).max(1000).optional(),
    privateNote: z.string().trim().min(1).max(1000).optional(),
  })
  .refine((value) => value.decision !== "rejected" || value.studentReason !== undefined, {
    path: ["studentReason"],
    message: "A rejection reason is required.",
  });

export type ManualStatPayload = z.output<typeof manualStatPayloadSchema>;
export type ManualStatPlatform = ManualStatPayload["platform"];
