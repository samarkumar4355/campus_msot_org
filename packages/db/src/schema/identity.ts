// plan.md §9.4 roles and single-use tokens. These are ours, not Better Auth's.
import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps, timestamptz } from "./columns";
import { activationTokenPurpose, adminTitle, grantRole } from "./enums";
import { student } from "./students";
import { campus } from "./tenancy";

/**
 * Additive role grants (plan.md §4.2). Rows are never deleted: revoking sets `revoked_at` and
 * `revoked_by`, so the history stays auditable. `granted_by` is NULL for system grants (the
 * bootstrap CLI, actor `system:bootstrap` in the audit log).
 */
export const roleAssignment = pgTable(
  "role_assignment",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    role: grantRole("role").notNull(),
    /** Required for campus_admin, NULL for global grants (CHECK below). */
    campusId: uuid("campus_id").references(() => campus.id),
    /** Required for campus_admin, NULL otherwise (CHECK below). */
    title: adminTitle("title"),
    grantedBy: uuid("granted_by").references(() => user.id),
    grantedAt: timestamptz("granted_at").notNull().defaultNow(),
    revokedBy: uuid("revoked_by").references(() => user.id),
    revokedAt: timestamptz("revoked_at"),
    reason: text("reason"),
    ...timestamps(),
  },
  (t) => [
    check(
      "role_assignment_campus_scope_check",
      sql`(${t.role} = 'campus_admin') = (${t.campusId} IS NOT NULL)`,
    ),
    check(
      "role_assignment_title_check",
      sql`(${t.role} = 'campus_admin') = (${t.title} IS NOT NULL)`,
    ),
    check(
      "role_assignment_revocation_check",
      sql`(${t.revokedBy} IS NULL OR ${t.revokedAt} IS NOT NULL) AND (${t.revokedAt} IS NULL OR ${t.revokedAt} >= ${t.grantedAt})`,
    ),
    check("role_assignment_reason_length_check", sql`char_length(${t.reason}) <= 500`),
    // At most one active campus-admin grant per user (one campus).
    uniqueIndex("role_assignment_one_active_campus_admin_idx")
      .on(t.userId)
      .where(sql`${t.role} = 'campus_admin' AND ${t.revokedAt} IS NULL`),
    // At most one active grant of each role per user.
    uniqueIndex("role_assignment_active_user_role_idx")
      .on(t.userId, t.role)
      .where(sql`${t.revokedAt} IS NULL`),
    index("role_assignment_campus_id_idx")
      .on(t.campusId)
      .where(sql`${t.revokedAt} IS NULL`),
  ],
);

/**
 * Single-use links (plan.md §6.2, §10.1): student activation (Phase 6), staff invitations
 * (Phase 7) and set-password links (Phase 4 bootstrap). Only the SHA-256 hex digest of the token is
 * stored. A student-activation token points at the roster row (no user exists yet); every other
 * purpose points at an existing user.
 */
export const activationToken = pgTable(
  "activation_token",
  {
    id: idColumn(),
    purpose: activationTokenPurpose("purpose").notNull(),
    tokenHash: text("token_hash").notNull(),
    studentId: uuid("student_id").references(() => student.id),
    userId: uuid("user_id").references(() => user.id),
    expiresAt: timestamptz("expires_at").notNull(),
    usedAt: timestamptz("used_at"),
    /** Failed attempts against this token (roll-number checks: max 5, plan.md §10.1 item 8). */
    attempts: smallint("attempts").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    unique("activation_token_token_hash_key").on(t.tokenHash),
    check("activation_token_token_hash_format_check", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "activation_token_subject_check",
      sql`(${t.purpose} = 'student_activation') = (${t.studentId} IS NOT NULL) AND (${t.purpose} = 'student_activation') = (${t.userId} IS NULL)`,
    ),
    check("activation_token_attempts_check", sql`${t.attempts} >= 0`),
    index("activation_token_student_id_idx").on(t.studentId),
    index("activation_token_user_id_idx").on(t.userId),
  ],
);
