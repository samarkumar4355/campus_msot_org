import { z } from "zod";

import { defineList, type ListQuery } from "./define";

/** Student statuses used by list filters and DS-4 default exclusion. */
export const STUDENT_LIST_STATUSES = [
  "invited",
  "active",
  "inactive",
  "graduated",
  "transferred",
] as const;

export type StudentListStatus = (typeof STUDENT_LIST_STATUSES)[number];

/** Default statuses shown when no `status` filter is active (DS-4 excludes inactive/graduated/transferred). */
export const DEFAULT_ACTIVE_STUDENT_STATUSES = ["invited", "active"] as const;

export const STUDENT_COMPLETION_FILTERS = [
  "complete",
  "incomplete",
  "missing_github",
  "missing_linkedin",
  "missing_resume",
  "missing_leetcode",
] as const;

export type StudentCompletionFilter = (typeof STUDENT_COMPLETION_FILTERS)[number];

export const STUDENT_LIST_SORT_KEYS = [
  "rollNo",
  "fullName",
  "campus",
  "batch",
  "year",
  "section",
  "profileCompletion",
  "status",
] as const;

export type StudentListSortKey = (typeof STUDENT_LIST_SORT_KEYS)[number];

export const STUDENT_LIST_FILTERS = {
  q: z.string().trim().min(1).max(100),
  campusId: z.uuid(),
  batch: z.uuid(),
  year: z.coerce.number().int().min(1).max(6),
  section: z.string().trim().min(1).max(16),
  track: z.string().trim().min(1).max(80),
  status: z.array(z.enum(STUDENT_LIST_STATUSES)),
  completion: z.enum(STUDENT_COMPLETION_FILTERS),
  platform: z.enum(["github", "leetcode", "codeforces", "codechef", "gfg", "hackerrank"]),
  needsFollowup: z.stringbool(),
};

/**
 * Canonical `ListDefinition` for `/admin/students`, `/hq/students`, and Phase 8.4 CSV exports
 * (plan.md §11.11, §14.2, P8-AC-1). Browser-safe (Zod only).
 */
export const STUDENT_LIST_DEFINITION = defineList({
  sortKeys: STUDENT_LIST_SORT_KEYS,
  defaultSort: { key: "rollNo", dir: "asc" },
  filters: STUDENT_LIST_FILTERS,
  defaultPageSize: 25,
  pageSizeOptions: [10, 25, 50, 100],
});

export type StudentListQuery = ListQuery<StudentListSortKey, typeof STUDENT_LIST_FILTERS>;
export type StudentListFilters = StudentListQuery["filters"];
