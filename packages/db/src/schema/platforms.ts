// plan.md §9.5: `external_account` (+ `handle_conflict`, Phase 10). Sync state and metrics tables
// arrive in Phase 11, GitHub and OSS tables in Phase 12.
import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { user } from "./auth";
import { citext, idColumn, timestamps, timestamptz } from "./columns";
import { externalPlatform } from "./enums";
import { student } from "./students";
import { campus } from "./tenancy";

export const externalAccount = pgTable(
  "external_account",
  {
    id: idColumn(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id),
    platform: externalPlatform("platform").notNull(),
    /** Handle with the case the student typed (plan.md §11.2). */
    handle: text("handle").notNull(),
    /** Normalised handle (plan.md §11.2 rules, `@campus-msot/core/profiles`). */
    handleNormalized: citext("handle_normalized").notNull(),
    /** Canonical profile URL. */
    profileUrl: text("profile_url").notNull(),
    /** Platform's own user id, e.g. the GitHub numeric id from OAuth (Phase 12). */
    platformUserId: text("platform_user_id"),
    ownershipVerifiedAt: timestamptz("ownership_verified_at"),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    // A handle belongs to at most one active student; a student has one active handle per platform.
    uniqueIndex("external_account_platform_handle_active_idx")
      .on(t.platform, t.handleNormalized)
      .where(sql`${t.active}`),
    uniqueIndex("external_account_student_platform_active_idx")
      .on(t.studentId, t.platform)
      .where(sql`${t.active}`),
    uniqueIndex("external_account_verified_github_id_idx")
      .on(t.platformUserId)
      .where(sql`${t.active} AND ${t.platform} = 'github' AND ${t.platformUserId} IS NOT NULL`),
    index("external_account_student_id_idx").on(t.studentId),
    check(
      "external_account_handle_length_check",
      sql`char_length(${t.handle}) BETWEEN 1 AND 100 AND char_length(${t.handleNormalized}) BETWEEN 1 AND 100`,
    ),
    check(
      "external_account_profile_url_check",
      sql`${t.profileUrl} ~ '^https://' AND char_length(${t.profileUrl}) <= 2048`,
    ),
  ],
);

/**
 * Admin-visible flag raised when a student tries to link a handle that another active student
 * already holds (plan.md §11.2 "flagged for admin resolution", R6). The claim itself is refused;
 * this row lets the campus admins of either student see and resolve it. One open flag per
 * (claimant, platform, handle).
 */
export const handleConflict = pgTable(
  "handle_conflict",
  {
    id: idColumn(),
    claimantStudentId: uuid("claimant_student_id")
      .notNull()
      .references(() => student.id),
    claimantCampusId: uuid("claimant_campus_id")
      .notNull()
      .references(() => campus.id),
    holderStudentId: uuid("holder_student_id")
      .notNull()
      .references(() => student.id),
    holderCampusId: uuid("holder_campus_id")
      .notNull()
      .references(() => campus.id),
    platform: externalPlatform("platform").notNull(),
    handleNormalized: citext("handle_normalized").notNull(),
    /** The handle as the claimant typed it. */
    attemptedHandle: text("attempted_handle").notNull(),
    resolvedAt: timestamptz("resolved_at"),
    resolvedBy: uuid("resolved_by").references(() => user.id),
    resolutionNote: text("resolution_note"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("handle_conflict_open_claim_idx")
      .on(t.claimantStudentId, t.platform, t.handleNormalized)
      .where(sql`${t.resolvedAt} IS NULL`),
    index("handle_conflict_claimant_campus_idx").on(t.claimantCampusId, t.resolvedAt),
    index("handle_conflict_holder_campus_idx").on(t.holderCampusId, t.resolvedAt),
    index("handle_conflict_holder_student_idx").on(t.holderStudentId),
    check(
      "handle_conflict_distinct_students_check",
      sql`${t.claimantStudentId} <> ${t.holderStudentId}`,
    ),
    check(
      "handle_conflict_resolution_check",
      sql`(${t.resolvedAt} IS NULL) = (${t.resolvedBy} IS NULL) AND char_length(coalesce(${t.resolutionNote}, '')) <= 500`,
    ),
  ],
);
