import { and, count, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { getDb, schema } from "@campus-msot/db";

import { requireFreshAuth } from "../auth";
import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "../authz";
import {
  assignStudentAdmin,
  queryAssignableStudents,
  revokeAdminGrant,
  RuleViolationError,
  type AssignableStudentRow,
} from "../dal";

// President handover (campus admin zone, /admin/team). The campus manager account is run by the
// Tech Club president: they give access to the next president (a student of the same campus) and
// remove access, but the campus can never be left without a holder. HQ still manages every grant.

const FRESH_AUTH_MINUTES = 15;

interface TeamPolicy {
  readonly scope: Scope;
  readonly campusId: string;
  readonly actorUserId: string;
}

async function teamPolicy(viewer: Viewer, ctx: PolicyEvalContext): Promise<TeamPolicy> {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const scope = await ctx.scopeFor("admin_team", "read");
  const campusId = managedCampusId(scope);
  if (!campusId)
    throw new ForbiddenError("Only a campus manager can change the campus team.", "role_forbidden");
  const decision = can(viewer, "admin_team:handover", { campusId });
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  requireFreshAuth(viewer.session, FRESH_AUTH_MINUTES);
  return { scope, campusId, actorUserId: viewer.userId };
}

/** The single campus a campus manager scope covers, or null for any other scope. */
export function managedCampusId(scope: Scope): string | null {
  if (scope.audience !== "campus_admin_staff" && scope.audience !== "campus_admin_student")
    return null;
  if (scope.campusIds === "all" || scope.campusIds.length !== 1) return null;
  return scope.campusIds[0] ?? null;
}

/** Students of the manager's own campus matching `q`, for the handover picker. */
export async function searchHandoverCandidates(
  scope: Scope,
  q: string,
): Promise<AssignableStudentRow[]> {
  const campusId = managedCampusId(scope);
  if (!campusId) throw new ForbiddenError("Only a campus manager can hand over.", "role_forbidden");
  return queryAssignableStudents(getDb(), { campusId, q });
}

export const handOverSchema = z.strictObject({
  studentId: z.uuid("Choose a student."),
  note: z
    .string()
    .trim()
    .max(500)
    .transform((value) => (value.length ? value : null))
    .nullish()
    .transform((value) => value ?? null),
});

/** Give the campus manager account to another student of the same campus (as President). */
export const handOverPresidencyAction = action<
  typeof handOverSchema,
  TeamPolicy,
  { grantId: string; campusId: string; userId: string; studentId: string }
>(
  {
    key: "team.handover",
    module: "admin_team",
    policy: (viewer, _input, ctx) => teamPolicy(viewer, ctx),
    audit: {
      action: "role.assign",
      entityType: "role_assignment",
      entityId: ({ result }) => result.grantId,
      campusId: ({ result }) => result.campusId,
      after: ({ result }) => ({
        userId: result.userId,
        role: "campus_admin",
        campusId: result.campusId,
        title: "president",
      }),
      meta: ({ result }) => ({ source: "president_handover", studentId: result.studentId }),
    },
  },
  handOverSchema,
  async ({ input, policy, tx }) => {
    // Another campus's student is "not found" here, so the id reveals nothing.
    const [target] = await tx
      .select({ campusId: schema.student.campusId })
      .from(schema.student)
      .where(eq(schema.student.id, input.studentId))
      .limit(1);
    if (target?.campusId !== policy.campusId) throw new NotFoundError("Student not found.");
    const grant = await assignStudentAdmin(tx, {
      actorUserId: policy.actorUserId,
      campusId: policy.campusId,
      studentId: input.studentId,
      title: "president",
      note: input.note,
    });
    return {
      grantId: grant.grantId,
      campusId: grant.campusId,
      userId: grant.userId,
      studentId: grant.studentId,
    };
  },
);

export const removeAccessSchema = z.strictObject({
  grantId: z.uuid(),
  reason: z.string().trim().min(3, "Give a short reason.").max(500),
});

/** Remove a campus admin grant on the actor's own campus; never the last one, never one's own. */
export const removeCampusAccessAction = action<
  typeof removeAccessSchema,
  TeamPolicy,
  { grantId: string; campusId: string; userId: string }
>(
  {
    key: "team.revoke",
    module: "admin_team",
    policy: (viewer, _input, ctx) => teamPolicy(viewer, ctx),
    audit: {
      action: "role.revoke",
      entityType: "role_assignment",
      entityId: ({ result }) => result.grantId,
      campusId: ({ result }) => result.campusId,
      meta: ({ input }) => ({ source: "campus_team", reason: input.reason }),
    },
  },
  removeAccessSchema,
  async ({ input, policy, tx }) => {
    const [grant] = await tx
      .select({
        id: schema.roleAssignment.id,
        userId: schema.roleAssignment.userId,
        campusId: schema.roleAssignment.campusId,
      })
      .from(schema.roleAssignment)
      .where(
        and(
          eq(schema.roleAssignment.id, input.grantId),
          eq(schema.roleAssignment.role, "campus_admin"),
          eq(schema.roleAssignment.campusId, policy.campusId),
          isNull(schema.roleAssignment.revokedAt),
        ),
      )
      .for("update");
    if (!grant) throw new NotFoundError("Team member not found.");
    const [holders] = await tx
      .select({ total: count() })
      .from(schema.roleAssignment)
      .where(
        and(
          eq(schema.roleAssignment.role, "campus_admin"),
          eq(schema.roleAssignment.campusId, policy.campusId),
          isNull(schema.roleAssignment.revokedAt),
        ),
      );
    if ((holders?.total ?? 0) <= 1)
      throw new RuleViolationError(
        "The campus needs at least one campus manager. Hand over to the next president first.",
        undefined,
        "last_campus_admin",
      );
    await revokeAdminGrant(tx, {
      actorUserId: policy.actorUserId,
      grantId: grant.id,
      reason: input.reason,
    });
    return { grantId: grant.id, campusId: policy.campusId, userId: grant.userId };
  },
);
