import { z } from "zod";

import { ANALYTICS_FILTERS } from "./analytics";
import { defineList, type ListQuery } from "./define";

export const REPORT_KEYS = [
  "campus-comparison",
  "readiness",
  "profile-adoption",
  "coding",
  "open-source",
  "verification",
  "opportunities",
  "sgpa",
  "action-required",
] as const;
export const reportKeySchema = z.enum(REPORT_KEYS);
export type ReportKey = z.infer<typeof reportKeySchema>;
export const REPORT_TITLES: Readonly<Record<ReportKey, string>> = {
  "campus-comparison": "Campus comparison and verification throughput",
  readiness: "Readiness by batch and year",
  "profile-adoption": "Profile completion and platform adoption",
  coding: "Coding participation and trends",
  "open-source": "Open-source activity",
  verification: "Verification status and age",
  opportunities: "Opportunities and bookmarks",
  sgpa: "SGPA by semester",
  "action-required": "Students requiring action",
};
export const REPORT_LIST = defineList({
  sortKeys: ["campus", "group", "period", "metric", "value"] as const,
  defaultSort: { key: "campus", dir: "asc" },
  filters: ANALYTICS_FILTERS,
});
export type ReportQuery = ListQuery<
  "campus" | "group" | "period" | "metric" | "value",
  typeof ANALYTICS_FILTERS
>;
