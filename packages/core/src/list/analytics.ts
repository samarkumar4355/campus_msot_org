import { z } from "zod";

import { defineList, type ListQuery } from "./define";

export const ANALYTICS_PLATFORMS = [
  "github",
  "leetcode",
  "codeforces",
  "codechef",
  "gfg",
  "hackerrank",
] as const;
export const ANALYTICS_FILTERS = {
  campusId: z.uuid(),
  sessionId: z.uuid(),
  year: z.coerce.number().int().min(1).max(6),
  batchId: z.uuid(),
  sectionId: z.uuid(),
  category: z.enum(["Ready", "Almost", "Needs Work"]),
  platform: z.enum(ANALYTICS_PLATFORMS),
  from: z.iso.date(),
  to: z.iso.date(),
};
export const COMPARISON_LIST = defineList({
  sortKeys: ["campus"] as const,
  defaultSort: { key: "campus", dir: "asc" },
  filters: ANALYTICS_FILTERS,
});
export type AnalyticsQuery = ListQuery<"campus", typeof ANALYTICS_FILTERS>;
export type AnalyticsFilters = AnalyticsQuery["filters"];
