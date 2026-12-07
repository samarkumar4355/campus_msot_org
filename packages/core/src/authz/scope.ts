import { getDb, type CampusScope, type Executor } from "@campus-msot/db";

import { requireMfaSatisfied } from "../auth";
import { getSetting, type SettingValue } from "../settings";
import { ForbiddenError, ProfileIncompleteError, UnauthenticatedError } from "./errors";

import type { Audience, Module, ScopeIntent, Viewer, ViewerGrant } from "./types";

declare const ScopeBrand: unique symbol;

export interface ScopeValue {
  readonly campusIds: CampusScope;
  readonly batchIds?: readonly [string, ...string[]];
  readonly ownStudentId?: string;
  readonly audience: Audience;
}

/** Branded authorization scope: only `scopeFor()` inside authz may construct one. */
export type Scope = ScopeValue & { readonly [ScopeBrand]: "Scope" };

interface ScopeAuditContext {
  readonly viewer: Viewer;
  readonly module: Module;
}
const auditContexts = new WeakMap<Scope, ScopeAuditContext>();

export function getScopeAuditContext(scope: Scope): ScopeAuditContext | undefined {
  return auditContexts.get(scope);
}

function createScope(value: ScopeValue, context: ScopeAuditContext): Scope {
  const scope = Object.freeze({ ...value }) as Scope;
  auditContexts.set(scope, context);
  return scope;
}

export interface ScopeSettingsSnapshot {
  readonly "directory.crossCampus"?: SettingValue<"directory.crossCampus">;
  readonly "leaderboard.studentScope"?: SettingValue<"leaderboard.studentScope">;
}

export interface ScopeForOptions {
  readonly db?: Executor;
  /**
   * Optional `campusId` supplied by caller/query/body for DS-1 enforcement:
   * - `campus_admin`: rejected with `ForbiddenError` if it differs from the grant's `campus_id`;
   * - `super_admin`: `scope.campusIds` stays `"all"` (DS-5: campus selector is filter-only);
   * - `student`: rejected with `ForbiddenError` if it differs from `viewer.student.campusId` when
   *   cross-campus reads are not enabled.
   */
  readonly requestedCampusId?: string;
  /** Optional preloaded DS-3 settings (primarily for unit tests). */
  readonly settings?: ScopeSettingsSnapshot;
  /** Use the linked active student capability inside `/app`, even when that user also has a grant. */
  readonly studentContext?: boolean;
}

const PUBLIC_MODULES: ReadonlySet<Module> = new Set(["public", "campus_public", "practice", "blogs"]);
const INCOMPLETE_PROFILE_ALLOWED_MODULES: ReadonlySet<Module> = new Set([
  "public",
  "campus_public",
  "practice",
  "blogs",
  "auth",
  "activation",
  "profile",
  "manual_stats",
]);
const ADMIN_ONLY_MODULES: ReadonlySet<Module> = new Set([
  "students",
  "review_notes",
  "admin_team",
  "tenancy",
  "settings",
  "imports",
  "audit",
  "integrations",
  "reports",
]);
const SUPER_ADMIN_ONLY_WRITE_MODULES: ReadonlySet<Module> = new Set([
  "public",
  "campus_public",
  "academics",
  "admin_team",
  "tenancy",
  "settings",
]);
const SUPER_ADMIN_ONLY_READ_MODULES: ReadonlySet<Module> = new Set(["settings"]);

export function campusAdminAudience(
  grant: Extract<ViewerGrant, { role: "campus_admin" }>,
): "campus_admin_staff" | "campus_admin_student" {
  return grant.title === "president" || grant.title === "vice_president"
    ? "campus_admin_student"
    : "campus_admin_staff";
}

export function findCampusAdminGrant(
  viewer: Viewer,
): Extract<ViewerGrant, { role: "campus_admin" }> | undefined {
  for (const grant of viewer.grants) {
    if (grant.role === "campus_admin") return grant;
  }
  return undefined;
}

function hasGrant(viewer: Viewer, role: ViewerGrant["role"]): boolean {
  return viewer.grants.some((g) => g.role === role);
}

/** Resolve the audience a viewer maps to for a given module & intent. */
export function resolveAudienceForViewer(
  viewer: Viewer,
  module: Module,
  intent: ScopeIntent,
): Audience {
  if (!viewer.authenticated) return "anonymous";
  if (hasGrant(viewer, "super_admin")) return "super_admin";
  const campusAdmin = findCampusAdminGrant(viewer);
  if (campusAdmin && !(module === "profile" || (module === "exports" && intent === "read"))) {
    return campusAdminAudience(campusAdmin);
  }
  if (module === "public" || module === "campus_public" || module === "practice") {
    return viewer.student?.status === "active" ? "members" : "anonymous";
  }
  if (
    intent === "write" ||
    module === "profile" ||
    module === "academics" ||
    module === "readiness"
  ) {
    return "self";
  }
  return "members";
}

async function readSetting<K extends keyof ScopeSettingsSnapshot>(
  key: K,
  options?: ScopeForOptions,
): Promise<NonNullable<ScopeSettingsSnapshot[K]>> {
  const override = options?.settings?.[key];
  if (override !== undefined) return override;
  const db = options?.db ?? getDb();
  return getSetting(db, key) as Promise<NonNullable<ScopeSettingsSnapshot[K]>>;
}

/**
 * Derive a branded {@link Scope} for `(viewer, module, intent)`.
 * Follows plan.md §4.3–§4.6 (DS-1, DS-3, DS-5, DS-6) and throws typed authz errors on denial.
 */
export async function scopeFor(
  viewer: Viewer,
  module: Module,
  intent: ScopeIntent,
  options?: ScopeForOptions,
): Promise<Scope> {
  const buildScope = (value: ScopeValue): Scope => createScope(value, { viewer, module });
  if (PUBLIC_MODULES.has(module) && intent === "read") {
    if (viewer.authenticated && hasGrant(viewer, "super_admin")) {
      requireMfaSatisfied({ twoFactorEnabled: viewer.twoFactorEnabled, isSuperAdmin: true });
    }
    return buildScope({
      campusIds: "all",
      audience: "anonymous",
      ...(viewer.authenticated && viewer.student ? { ownStudentId: viewer.student.id } : {}),
    });
  }

  if (!viewer.authenticated) {
    throw new UnauthenticatedError();
  }

  const isSuperAdmin = hasGrant(viewer, "super_admin");
  if (isSuperAdmin) {
    requireMfaSatisfied({ twoFactorEnabled: viewer.twoFactorEnabled, isSuperAdmin: true });
  }

  const campusAdmin = findCampusAdminGrant(viewer);
  const isContentEditor = hasGrant(viewer, "content_editor");
  const studentContext = options?.studentContext === true && viewer.student !== undefined;

  // DS-6: content_editor applies only to practice content, never student/campus tables.
  if (module === "practice" && intent === "write") {
    if (isSuperAdmin) {
      return buildScope({ campusIds: "all", audience: "super_admin" });
    }
    if (isContentEditor) {
      return buildScope({ campusIds: "all", audience: "members" });
    }
    throw new ForbiddenError(
      "Only Super Admin or content editors may manage practice content.",
      "role_forbidden",
    );
  }

  if (isSuperAdmin && !studentContext) {
    // Super Admin has no student-owned profile unless they also hold a student row (plan.md §4.3).
    if (module === "profile" && !viewer.student) {
      throw new ForbiddenError("Super Admin has no student profile record.", "no_student_record");
    }
    return buildScope({
      campusIds: "all",
      audience: "super_admin",
      ...(viewer.student ? { ownStudentId: viewer.student.id } : {}),
    });
  }

  if (campusAdmin && !studentContext) {
    if (
      SUPER_ADMIN_ONLY_READ_MODULES.has(module) ||
      (intent === "write" && SUPER_ADMIN_ONLY_WRITE_MODULES.has(module))
    ) {
      throw new ForbiddenError("This operation is restricted to Super Admin.", "super_admin_only");
    }
    if (
      module === "imports" &&
      intent === "write" &&
      options?.requestedCampusId &&
      options.requestedCampusId !== campusAdmin.campusId
    ) {
      throw new ForbiddenError("Campus scope mismatch.", "campus_scope_mismatch");
    }
    if (module === "profile") {
      if (!viewer.student || viewer.student.status !== "active") {
        throw new ForbiddenError(
          "An active student record is required for own profile.",
          "no_student_record",
        );
      }
      return buildScope({
        campusIds: [viewer.student.campusId],
        ownStudentId: viewer.student.id,
        audience: "self",
      });
    }

    // DS-1: campus comes strictly from the grant; reject any mismatched requestedCampusId.
    if (options?.requestedCampusId && options.requestedCampusId !== campusAdmin.campusId) {
      throw new ForbiddenError(
        "Requested campus does not match assigned campus grant.",
        "campus_scope_mismatch",
      );
    }

    return buildScope({
      campusIds: [campusAdmin.campusId],
      audience: campusAdminAudience(campusAdmin),
      ...(viewer.student ? { ownStudentId: viewer.student.id } : {}),
    });
  }

  // Remaining actor must be an active, email-verified student (DS-6 blocks content_editor here).
  if (!viewer.emailVerified) {
    throw new ForbiddenError("Email verification is required.", "email_unverified");
  }
  if (!viewer.student) {
    throw new ForbiddenError("A linked student record is required.", "no_student_record");
  }
  if (viewer.student.status !== "active") {
    throw new ForbiddenError("Student account is not active.", "student_inactive");
  }

  if (!INCOMPLETE_PROFILE_ALLOWED_MODULES.has(module) && !viewer.student.profileComplete) {
    throw new ProfileIncompleteError();
  }

  if (ADMIN_ONLY_MODULES.has(module)) {
    throw new ForbiddenError("Administrator access is required.", "role_forbidden");
  }
  if (
    intent === "write" &&
    (module === "opportunities" ||
      module === "events_clubs" ||
      module === "academics" ||
      module === "readiness")
  ) {
    throw new ForbiddenError("Student role cannot perform this mutation.", "role_forbidden");
  }

  // DS-1/DS-3 for student reads and writes:
  if (module === "directory" && intent === "read") {
    const crossCampus = await readSetting("directory.crossCampus", options);
    if (
      !crossCampus &&
      options?.requestedCampusId &&
      options.requestedCampusId !== viewer.student.campusId
    ) {
      throw new ForbiddenError(
        "Cross-campus directory access is disabled.",
        "campus_scope_mismatch",
      );
    }
    return buildScope({
      campusIds: crossCampus ? "all" : [viewer.student.campusId],
      ownStudentId: viewer.student.id,
      audience: "members",
    });
  }

  if (module === "leaderboards" && intent === "read") {
    const lbScope = await readSetting("leaderboard.studentScope", options);
    if (lbScope === "all") {
      return buildScope({
        campusIds: "all",
        ownStudentId: viewer.student.id,
        audience: "members",
      });
    }
    if (options?.requestedCampusId && options.requestedCampusId !== viewer.student.campusId) {
      throw new ForbiddenError(
        "Requested campus is outside student scope.",
        "campus_scope_mismatch",
      );
    }
    if (lbScope === "campus") {
      return buildScope({
        campusIds: [viewer.student.campusId],
        ownStudentId: viewer.student.id,
        audience: "members",
      });
    }
    if (!viewer.student.batchId) {
      throw new ForbiddenError(
        "Active batch enrolment is required for cohort reads.",
        "cohort_scope_mismatch",
      );
    }
    return buildScope({
      campusIds: [viewer.student.campusId],
      batchIds: [viewer.student.batchId],
      ownStudentId: viewer.student.id,
      audience: "members",
    });
  }

  if (module === "open_source" && intent === "read") {
    if (options?.requestedCampusId && options.requestedCampusId !== viewer.student.campusId) {
      throw new ForbiddenError(
        "Requested campus is outside student scope.",
        "campus_scope_mismatch",
      );
    }
    if (!viewer.student.batchId) {
      throw new ForbiddenError(
        "Active batch enrolment is required for cohort reads.",
        "cohort_scope_mismatch",
      );
    }
    return buildScope({
      campusIds: [viewer.student.campusId],
      batchIds: [viewer.student.batchId],
      ownStudentId: viewer.student.id,
      audience: "members",
    });
  }

  if (options?.requestedCampusId && options.requestedCampusId !== viewer.student.campusId) {
    throw new ForbiddenError("Requested campus is outside student scope.", "campus_scope_mismatch");
  }

  const selfOnlyModules: ReadonlySet<Module> = new Set([
    "auth",
    "profile",
    "handles",
    "manual_stats",
    "academics",
    "readiness",
    "exports",
  ]);
  const audience: Audience = intent === "write" || selfOnlyModules.has(module) ? "self" : "members";

  return buildScope({
    campusIds: [viewer.student.campusId],
    ownStudentId: viewer.student.id,
    audience,
  });
}
