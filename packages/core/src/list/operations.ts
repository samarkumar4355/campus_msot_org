import { z } from "zod";

import { defineList, type ListQuery } from "./define";

export const FOLLOWUP_REASON_CODES = [
  "incomplete_profile",
  "no_coding_handle",
  "inactive_30_days",
  "stale_sync",
  "failed_sync",
] as const;
export const FOLLOWUP_FILTERS = {
  campusId: z.uuid(),
  batchId: z.uuid(),
  q: z.string().trim().min(1).max(100),
  reason: z.enum(FOLLOWUP_REASON_CODES),
};
export const FOLLOWUP_LIST = defineList({
  sortKeys: ["fullName", "rollNo"] as const,
  defaultSort: { key: "fullName", dir: "asc" },
  filters: FOLLOWUP_FILTERS,
});
export type FollowupQuery = ListQuery<"fullName" | "rollNo", typeof FOLLOWUP_FILTERS>;
export const AUDIT_FILTERS = {
  recentDays: z.coerce.number().int().min(1).max(365),
  campusId: z.uuid(),
  actor: z.string().trim().min(1).max(150),
  action: z.string().trim().min(1).max(160),
  entity: z.string().trim().min(1).max(160),
  from: z.iso.date(),
  to: z.iso.date(),
};
export const AUDIT_LIST = defineList({
  sortKeys: ["at", "action", "entityType"] as const,
  defaultSort: { key: "at", dir: "desc" },
  filters: AUDIT_FILTERS,
});
export type AuditQuery = ListQuery<"at" | "action" | "entityType", typeof AUDIT_FILTERS>;
