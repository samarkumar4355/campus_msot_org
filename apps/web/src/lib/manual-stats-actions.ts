"use server";

import { z } from "zod";

import { submitManualStatsAction } from "@campus-msot/core/manual-stats";

import type { FormState } from "@/lib/form-state";

import { submitForm } from "@/lib/hq-form";

const nonNegative = z.coerce.number().int().min(0).max(10_000_000);
const optionalNumber = z.preprocess(
  (value) => (value === "" || value === undefined ? undefined : value),
  z.coerce.number().int().min(0).max(10_000_000).optional(),
);
const optionalText = z.preprocess(
  (value) => (value === "" || value === undefined ? undefined : value),
  z.string().trim().min(1).max(100).optional(),
);

const manualStatsFormSchema = z.discriminatedUnion("platform", [
  z.strictObject({
    platform: z.literal("leetcode"),
    easy: nonNegative,
    medium: nonNegative,
    hard: nonNegative,
    contestRating: optionalNumber,
    contestsAttended: optionalNumber,
    badge: optionalText,
  }),
  z
    .strictObject({
      platform: z.literal("codechef"),
      rating: nonNegative,
      highest: nonNegative,
      contests: nonNegative,
      solved: nonNegative,
      stars: z.coerce.number().int().min(0).max(7),
    })
    .refine((value) => value.highest >= value.rating, {
      path: ["highest"],
      message: "Highest rating must be at least the current rating.",
    }),
  z.strictObject({ platform: z.literal("gfg"), solved: nonNegative }),
]);

export async function submitManualStatsFormAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const fields = new FormData();
  for (const [key, value] of formData.entries())
    if (!key.startsWith("$ACTION_")) fields.append(key, value);
  return submitForm(manualStatsFormSchema, fields, (input) => submitManualStatsAction(input), {
    successPath: () => "/app/me/profile?manualStats=1#manual-platform-stats",
  });
}
