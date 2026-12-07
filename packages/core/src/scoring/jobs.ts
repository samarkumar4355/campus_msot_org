import { z } from "zod";

import { scoringAsOfDate } from "./as-of";
import { previewScoringConfig } from "./preview-inputs";
import { recomputeAll, recomputeRanks, recomputeStudent } from "./recompute";
import { getActiveScoringConfig, getScoringConfigVersion } from "./store";

import type { JobDefinition } from "../jobs/worker";

export const fullPreviewJobSchema = z.strictObject({ configVersionId: z.uuid() });
export const fullPreviewJob: JobDefinition<z.output<typeof fullPreviewJobSchema>> = {
  name: "readiness.preview.all",
  schema: fullPreviewJobSchema,
  singletonKey: (data) => `rdy:preview:${data.configVersionId}`,
  async handler(data, context) {
    const [candidate, active] = await Promise.all([
      getScoringConfigVersion(data.configVersionId, context.db),
      getActiveScoringConfig(context.db),
    ]);
    const result = await previewScoringConfig(
      candidate.config,
      active.config,
      2147483647,
      context.db,
    );
    return { ...result };
  },
};

const studentJobSchema = z.strictObject({ studentId: z.uuid() });
export const recomputeStudentJob: JobDefinition<z.output<typeof studentJobSchema>> = {
  name: "readiness.recompute.student",
  schema: studentJobSchema,
  singletonKey: (data) => `rdy:student:${data.studentId}`,
  async handler(data, context) {
    const result = await recomputeStudent(data.studentId, scoringAsOfDate(new Date()), context.db);
    return { ...result };
  },
};

const allJobSchema = z.strictObject({ configVersionId: z.uuid().optional() });
export const recomputeAllJob: JobDefinition<z.output<typeof allJobSchema>> = {
  name: "readiness.recompute.all",
  schema: allJobSchema,
  singletonKey: () => "rdy:all",
  schedule: { cron: "30 2 * * *", data: {} },
  async handler(data, context) {
    return recomputeAll(scoringAsOfDate(new Date()), data.configVersionId, context.db);
  },
};

const ranksJobSchema = z.strictObject({});
export const ranksJob: JobDefinition<z.output<typeof ranksJobSchema>> = {
  name: "readiness.ranks",
  schema: ranksJobSchema,
  singletonKey: () => "rdy:ranks",
  async handler(_data, context) {
    return { updated: await recomputeRanks(context.db) };
  },
};
