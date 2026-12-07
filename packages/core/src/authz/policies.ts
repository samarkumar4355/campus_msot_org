import { isMfaSatisfied } from "../auth";
import { allowedKeysFor, type EntityKey } from "./fields";
import { campusAdminAudience, findCampusAdminGrant } from "./scope";
import { ANONYMOUS_VIEWER } from "./viewer";

import type {
  Action,
  Audience,
  Capability,
  Decision,
  DenyReason,
  Module,
  ResourceRef,
  Viewer,
} from "./types";

interface ActionPolicy {
  readonly module: Module;
  readonly allowAnonymous?: boolean;
  readonly allowIncompleteProfile?: boolean;
  readonly allowedRoles: readonly Capability[];
  /** Student must own the resource (`resource.studentId === viewer.student.id`). */
  readonly requireOwnership?: boolean;
  /** Students may read this across every campus (leaderboards are public to all students). */
  readonly openToAllCampuses?: boolean;
  /** Layer 8 administrative exception: Super Admin only. */
  readonly superAdminOnly?: boolean;
  /** Layer 8 administrative exception: nobody may verify their own work item/stat. */
  readonly forbidSelfVerification?: boolean;
  /** Layer 8 administrative exception: a campus admin cannot alter their own grants. */
  readonly forbidSelfGrantMutation?: boolean;
  /** Optional entity (or entities) for Layer 7 explicit field checks. */
  readonly entity?: EntityKey;
  readonly entities?: readonly EntityKey[];
}

export const ACTION_POLICIES: Readonly<Record<Action, ActionPolicy>> = {
  "public:read": {
    module: "public",
    allowAnonymous: true,
    allowIncompleteProfile: true,
    allowedRoles: ["anonymous", "student", "campus_admin", "super_admin", "content_editor"],
  },
  "public:update": {
    module: "public",
    allowedRoles: ["super_admin"],
    superAdminOnly: true,
  },
  "campus_public:read": {
    module: "campus_public",
    allowAnonymous: true,
    allowIncompleteProfile: true,
    allowedRoles: ["anonymous", "student", "campus_admin", "super_admin", "content_editor"],
    entity: "campus",
  },
  "practice:read": {
    module: "practice",
    allowAnonymous: true,
    allowIncompleteProfile: true,
    allowedRoles: ["anonymous", "student", "campus_admin", "super_admin", "content_editor"],
  },
  "practice:manage": {
    module: "practice",
    allowedRoles: ["super_admin", "content_editor"],
  },
  "auth:session_read": {
    module: "auth",
    allowIncompleteProfile: true,
    allowedRoles: ["student", "campus_admin", "super_admin", "content_editor"],
    requireOwnership: true,
  },
  "auth:session_revoke_own": {
    module: "auth",
    allowIncompleteProfile: true,
    allowedRoles: ["student", "campus_admin", "super_admin", "content_editor"],
    requireOwnership: true,
  },
  "auth:session_revoke_any": {
    module: "auth",
    allowedRoles: ["super_admin"],
    superAdminOnly: true,
  },
  "profile:read_own": {
    module: "profile",
    allowIncompleteProfile: true,
    allowedRoles: ["student"],
    requireOwnership: true,
    entity: "student_profile",
  },
  "profile:update_own": {
    module: "profile",
    allowIncompleteProfile: true,
    allowedRoles: ["student"],
    requireOwnership: true,
    entity: "student_profile",
  },
  "directory:read": {
    module: "directory",
    allowedRoles: ["student", "campus_admin", "super_admin"],
    entities: ["student", "student_profile"],
  },
  "students:read": {
    module: "students",
    allowedRoles: ["campus_admin", "super_admin"],
    entity: "student",
  },
  "students:create": {
    module: "students",
    allowedRoles: ["campus_admin"],
    entity: "student",
  },
  "students:update": {
    module: "students",
    allowedRoles: ["campus_admin"],
    entity: "student",
  },
  "students:deactivate": {
    module: "students",
    allowedRoles: ["campus_admin"],
    entity: "student",
  },
  "students:transfer": {
    module: "students",
    allowedRoles: ["super_admin"],
    superAdminOnly: true,
    entity: "student",
  },
  "handles:update_own": {
    module: "handles",
    allowIncompleteProfile: true,
    allowedRoles: ["student"],
    requireOwnership: true,
    entity: "external_account",
  },
  "handles:correct": {
    module: "handles",
    allowedRoles: ["campus_admin"],
    entity: "external_account",
  },
  "manual_stats:submit": {
    module: "manual_stats",
    allowIncompleteProfile: true,
    allowedRoles: ["student"],
    requireOwnership: true,
  },
  "manual_stats:verify": {
    module: "manual_stats",
    allowedRoles: ["campus_admin"],
    forbidSelfVerification: true,
  },
  "leaderboards:read": {
    module: "leaderboards",
    allowedRoles: ["student", "campus_admin", "super_admin"],
    openToAllCampuses: true,
  },
  "open_source:read": {
    module: "open_source",
    allowedRoles: ["student", "campus_admin", "super_admin"],
    openToAllCampuses: true,
  },
  "open_source:disqualify": {
    module: "open_source",
    allowedRoles: ["campus_admin"],
  },
  "open_source:configure": {
    module: "open_source",
    allowedRoles: ["super_admin"],
    superAdminOnly: true,
  },
  "work_items:read": {
    module: "work_items",
    allowedRoles: ["student", "campus_admin", "super_admin"],
  },
  "work_items:mutate_own": {
    module: "work_items",
    allowIncompleteProfile: true,
    allowedRoles: ["student"],
    requireOwnership: true,
  },
  "work_items:verify": {
    module: "work_items",
    allowedRoles: ["campus_admin"],
    forbidSelfVerification: true,
  },
  "review_notes:read": {
    module: "review_notes",
    allowedRoles: ["campus_admin", "super_admin"],
  },
  "review_notes:create": {
    module: "review_notes",
    allowedRoles: ["campus_admin"],
  },
  "opportunities:read": {
    module: "opportunities",
    allowedRoles: ["student", "campus_admin", "super_admin"],
  },
  "opportunities:manage_campus": {
    module: "opportunities",
    allowedRoles: ["campus_admin"],
  },
  // HQ is view-only, so nobody publishes all-campus listings any more; each campus manager posts
  // for their own campus. Kept as a policy so old all-campus rows stay read-only.
  "opportunities:manage_global": {
    module: "opportunities",
    allowedRoles: [],
  },
  "events_clubs:read": {
    module: "events_clubs",
    allowedRoles: ["student", "campus_admin", "super_admin"],
  },
  "events_clubs:manage": {
    module: "events_clubs",
    allowedRoles: ["campus_admin"],
  },
  "blogs:read": {
    module: "blogs",
    allowAnonymous: true,
    allowIncompleteProfile: true,
    allowedRoles: ["anonymous", "student", "campus_admin", "super_admin", "content_editor"],
  },
  "blogs:create": {
    module: "blogs",
    allowIncompleteProfile: true,
    allowedRoles: ["student", "campus_admin", "super_admin", "content_editor"],
  },
  "blogs:update": {
    module: "blogs",
    allowIncompleteProfile: true,
    allowedRoles: ["student", "campus_admin", "super_admin", "content_editor"],
  },
  "blogs:delete": {
    module: "blogs",
    allowIncompleteProfile: true,
    allowedRoles: ["campus_admin", "super_admin"],
  },
  "academics:read": {
    module: "academics",
    allowedRoles: ["student", "campus_admin", "super_admin"],
    requireOwnership: true,
  },
  "academics:mutate": {
    module: "academics",
    allowedRoles: ["campus_admin"],
  },
  "readiness:read": {
    module: "readiness",
    allowedRoles: ["student", "campus_admin", "super_admin"],
    requireOwnership: true,
  },
  "readiness:configure": {
    module: "readiness",
    allowedRoles: ["super_admin"],
    superAdminOnly: true,
  },
  "readiness:snapshot_manage": {
    module: "readiness",
    allowedRoles: ["super_admin"],
    superAdminOnly: true,
  },
  "admin_team:read": {
    module: "admin_team",
    allowedRoles: ["campus_admin", "super_admin"],
  },
  "admin_team:manage": {
    module: "admin_team",
    allowedRoles: ["super_admin"],
    superAdminOnly: true,
    forbidSelfGrantMutation: true,
  },
  // The president (campus manager account) hands the account to the next president and removes
  // access on their own campus; the last holder can never be removed.
  "admin_team:handover": {
    module: "admin_team",
    allowedRoles: ["campus_admin"],
  },
  "tenancy:read": {
    module: "tenancy",
    allowedRoles: ["student", "campus_admin", "super_admin"],
  },
  "tenancy:manage": {
    module: "tenancy",
    allowedRoles: ["super_admin"],
    superAdminOnly: true,
  },
  "settings:read": {
    module: "settings",
    allowedRoles: ["super_admin"],
    superAdminOnly: true,
  },
  "settings:configure": {
    module: "settings",
    allowedRoles: ["super_admin"],
    superAdminOnly: true,
  },
  "imports:students": {
    module: "imports",
    allowedRoles: ["campus_admin"],
  },
  "imports:academics": {
    module: "imports",
    allowedRoles: ["campus_admin"],
  },
  "exports:own_data": {
    module: "exports",
    allowIncompleteProfile: true,
    allowedRoles: ["student"],
    requireOwnership: true,
  },
  "exports:list": {
    module: "exports",
    allowedRoles: ["campus_admin", "super_admin"],
  },
  "audit:read": {
    module: "audit",
    allowedRoles: ["campus_admin", "super_admin"],
  },
  "integrations:read": {
    module: "integrations",
    allowedRoles: ["campus_admin", "super_admin"],
  },
  "integrations:resync_own": {
    module: "integrations",
    allowedRoles: ["student"],
    requireOwnership: true,
  },
  "integrations:resync_student": {
    module: "integrations",
    allowedRoles: ["campus_admin", "super_admin"],
  },
  "integrations:configure": {
    module: "integrations",
    allowedRoles: ["super_admin"],
    superAdminOnly: true,
  },
  "reports:read": {
    module: "reports",
    allowedRoles: ["campus_admin", "super_admin"],
  },
  // Presidents (campus managers) write blogs for their campus; blogs are public to read.
  "blogs:manage": {
    module: "blogs",
    allowedRoles: ["campus_admin"],
  },
  // The weekly presidents' meeting: campus managers add and edit entries; HQ reads them.
  "meetings:read": {
    module: "meetings",
    allowedRoles: ["campus_admin", "super_admin"],
  },
  "meetings:manage": {
    module: "meetings",
    allowedRoles: ["campus_admin"],
  },
  // Products: every signed-in member reads all campuses' products. The owner student edits their
  // own; the president of the owner's campus edits, hides or deletes it. HQ is view-only.
  "products:read": {
    module: "products",
    allowedRoles: ["student", "campus_admin", "super_admin"],
    openToAllCampuses: true,
  },
  "products:mutate_own": {
    module: "products",
    allowedRoles: ["student"],
    requireOwnership: true,
  },
  "products:moderate": {
    module: "products",
    allowedRoles: ["campus_admin"],
  },
  // Votes, reviews and reports: any student on any campus, never on their own or team product.
  "products:engage": {
    module: "products",
    allowedRoles: ["student"],
    openToAllCampuses: true,
  },
};

function deny(layer: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8, reason: DenyReason, message: string): Decision {
  return { allowed: false, layer, reason, message };
}

function viewerCapabilities(viewer: Viewer): Capability[] {
  if (!viewer.authenticated) return ["anonymous"];
  const caps: Capability[] = [];
  for (const grant of viewer.grants) {
    if (!caps.includes(grant.role)) caps.push(grant.role);
  }
  if (viewer.student && viewer.student.status === "active" && viewer.emailVerified) {
    caps.push("student");
  }
  return caps;
}

function resolveGrantCapability(
  caps: readonly Capability[],
  allowedRoles: readonly Capability[],
): Capability | undefined {
  // Prefer highest-privilege matching grant so a President acting in /admin uses campus_admin,
  // while own-student actions (allowedRoles: ["student"]) resolve to "student".
  const precedence: readonly Capability[] = [
    "super_admin",
    "campus_admin",
    "content_editor",
    "student",
    "anonymous",
  ];
  return precedence.find((cap) => caps.includes(cap) && allowedRoles.includes(cap));
}

function audienceForCapability(
  viewer: Viewer,
  grantedBy: Capability,
  policy: ActionPolicy,
  resource: ResourceRef,
): Audience {
  if (grantedBy === "anonymous") return "anonymous";
  if (grantedBy === "super_admin") return "super_admin";
  if (grantedBy === "campus_admin") {
    const grant = findCampusAdminGrant(viewer);
    return grant ? campusAdminAudience(grant) : "campus_admin_staff";
  }
  if (grantedBy === "content_editor") return "members";
  if (
    policy.requireOwnership ||
    resource.isOwn ||
    (viewer.authenticated && viewer.student?.id && resource.studentId === viewer.student.id)
  ) {
    return "self";
  }
  return "members";
}

/**
 * Evaluate whether `viewer` may perform `action` on `resource`, strictly following the 8-layer
 * decision order in plan.md §4.4.
 */
export function can(
  viewerInput: Viewer | null,
  action: Action,
  resource: ResourceRef = {},
): Decision {
  const viewer = viewerInput ?? ANONYMOUS_VIEWER;
  const policy = ACTION_POLICIES[action];

  // Layer 1: Authentication (session, active student + email verified for member actions, MFA lock).
  if (!viewer.authenticated) {
    if (!policy.allowAnonymous) {
      return deny(1, "unauthenticated", "Authentication is required.");
    }
    return { allowed: true, audience: "anonymous", grantedBy: "anonymous", reason: "allowed" };
  }

  const isSuperAdmin = viewer.grants.some((g) => g.role === "super_admin");
  if (
    isSuperAdmin &&
    !isMfaSatisfied({ twoFactorEnabled: viewer.twoFactorEnabled, isSuperAdmin: true })
  ) {
    return deny(1, "mfa_required", "Super Admin must complete TOTP enrolment.");
  }

  const hasStaffGrant = viewer.grants.length > 0;
  if (!hasStaffGrant) {
    if (!viewer.emailVerified) {
      return deny(1, "email_unverified", "Verified email is required.");
    }
    if (!viewer.student) {
      return deny(1, "no_student_record", "An active student record is required.");
    }
    if (viewer.student.status !== "active") {
      return deny(1, "student_inactive", "Student record is not active.");
    }
  } else if (
    policy.allowedRoles.length === 1 &&
    policy.allowedRoles[0] === "student" &&
    (!viewer.student || viewer.student.status !== "active" || !viewer.emailVerified)
  ) {
    return deny(1, "no_student_record", "An active verified student record is required.");
  }

  // Layer 2: Profile gate. Applies to student capabilities on gated member modules.
  const caps = viewerCapabilities(viewer);
  const matchingNonStudentGrant = resolveGrantCapability(
    caps.filter((c) => c !== "student"),
    policy.allowedRoles,
  );
  if (
    !policy.allowIncompleteProfile &&
    !matchingNonStudentGrant &&
    viewer.student &&
    !viewer.student.profileComplete
  ) {
    return deny(2, "profile_incomplete", "Required profile fields must be completed first.");
  }

  // Layer 3: Role permission (with Layer 8 super_admin_only surfaced clearly when appropriate).
  const grantedBy = resolveGrantCapability(caps, policy.allowedRoles);
  if (!grantedBy) {
    if (policy.superAdminOnly && hasStaffGrant) {
      return deny(8, "super_admin_only", "This action is restricted to Super Admin.");
    }
    return deny(3, "role_forbidden", `Role does not permit action "${action}".`);
  }

  // Layer 4: Tenant (campus) scope.
  if (grantedBy === "campus_admin") {
    const grant = findCampusAdminGrant(viewer);
    if (!grant) return deny(3, "role_forbidden", "Missing campus_admin grant.");
    if (resource.campusId && resource.campusId !== grant.campusId && !resource.isGlobalTarget) {
      return deny(4, "campus_scope_mismatch", "Resource belongs to another campus.");
    }
  } else if (grantedBy === "student") {
    const student = viewer.student;
    if (!student) return deny(1, "no_student_record", "Missing student record.");
    const crossCampusAllowed =
      Boolean(resource.allowCrossCampus) ||
      Boolean(resource.isGlobalTarget) ||
      Boolean(policy.openToAllCampuses);
    if (resource.campusId && resource.campusId !== student.campusId && !crossCampusAllowed) {
      return deny(4, "campus_scope_mismatch", "Resource belongs to another campus.");
    }
  }

  // Layer 5: Ownership scope.
  if (grantedBy === "student" && policy.requireOwnership) {
    const ownId = viewer.student?.id;
    const targetStudentId = resource.studentId;
    const targetUserId = resource.targetUserId;
    if (action.startsWith("auth:session_")) {
      if (targetUserId && targetUserId !== viewer.userId) {
        return deny(5, "ownership_mismatch", "Cannot act on another user's session.");
      }
    } else if (!ownId || (targetStudentId !== undefined && targetStudentId !== ownId)) {
      return deny(5, "ownership_mismatch", "Students may only access their own records.");
    }
  }

  // Layer 7: Field-level privacy.
  const audience = audienceForCapability(viewer, grantedBy, policy, resource);
  const entities = policy.entities ?? (policy.entity ? [policy.entity] : []);
  if (resource.fields && resource.fields.length > 0 && entities.length > 0) {
    const allowed = new Set(entities.flatMap((entity) => allowedKeysFor(entity, audience)));
    const disallowed = resource.fields.find((f) => !allowed.has(f));
    if (disallowed) {
      return deny(7, "field_forbidden", `Field "${disallowed}" is not visible to "${audience}".`);
    }
  }

  // Layer 8: Administrative exceptions.
  if (
    policy.forbidSelfVerification &&
    viewer.student?.id &&
    resource.studentId === viewer.student.id
  ) {
    return deny(8, "self_verification_forbidden", "Nobody can verify their own work.");
  }
  if (
    policy.forbidSelfGrantMutation &&
    resource.targetUserId &&
    resource.targetUserId === viewer.userId
  ) {
    return deny(8, "self_grant_mutation_forbidden", "Users cannot modify their own grants.");
  }

  return { allowed: true, audience, grantedBy, reason: "allowed" };
}
