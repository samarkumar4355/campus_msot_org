import { and, eq, isNull } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import { writeAudit } from "../audit";

import type { GrantState } from "./session-limits";

export class MfaRequiredError extends Error {
  override name = "MfaRequiredError";
  readonly redirectTo = "/mfa/setup" as const;
}

export interface MfaSubject {
  twoFactorEnabled: boolean;
  grants?: readonly GrantState[];
  isSuperAdmin?: boolean;
}

export interface ActiveGrant {
  id: string;
  role: "campus_admin" | "super_admin" | "content_editor";
  campusId: string | null;
  title: "campus_manager" | "faculty_coordinator" | "president" | "vice_president" | "other" | null;
  revokedAt: Date | null;
}

/** Load active (`revoked_at IS NULL`) role grants for `userId`. */
export async function getActiveGrantsForUser(
  db: Executor = getDb(),
  userId: string,
): Promise<ActiveGrant[]> {
  return db
    .select({
      id: schema.roleAssignment.id,
      role: schema.roleAssignment.role,
      campusId: schema.roleAssignment.campusId,
      title: schema.roleAssignment.title,
      revokedAt: schema.roleAssignment.revokedAt,
    })
    .from(schema.roleAssignment)
    .where(and(eq(schema.roleAssignment.userId, userId), isNull(schema.roleAssignment.revokedAt)));
}

/** Record an insert-only audit entry when a user completes TOTP enrolment. */
export async function recordMfaEnrolled(userId: string, db: Executor = getDb()): Promise<void> {
  await writeAudit(
    {
      actor: { kind: "user", userId },
      action: "auth.mfa_enrolled",
      entityType: "user",
      entityId: userId,
    },
    db,
  );
}

/**
 * Plan.md §10.1 item 4: TOTP is mandatory for Super Admin.
 * Returns `true` when the user either does not hold an active `super_admin` grant or has
 * completed TOTP enrolment (`twoFactorEnabled === true`).
 */
export function isMfaSatisfied(subject: MfaSubject): boolean {
  const isSuperAdmin =
    subject.isSuperAdmin === true ||
    (subject.grants?.some((grant) => grant.role === "super_admin" && grant.revokedAt === null) ??
      false);
  if (!isSuperAdmin) return true;
  return subject.twoFactorEnabled === true;
}

/**
 * Guard called by Phase 5 `getViewer()` and Phase 4 routes. Throws {@link MfaRequiredError}
 * if an active Super Admin has not enrolled TOTP yet.
 */
export function requireMfaSatisfied(subject: MfaSubject): void {
  if (!isMfaSatisfied(subject)) {
    throw new MfaRequiredError(
      "Two-factor authentication enrolment is required for Super Admin accounts.",
    );
  }
}
