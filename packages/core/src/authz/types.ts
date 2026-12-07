export type Audience =
  "anonymous" | "self" | "members" | "campus_admin_staff" | "campus_admin_student" | "super_admin";

export type GrantRole = "campus_admin" | "super_admin" | "content_editor";

export type AdminTitle =
  "campus_manager" | "faculty_coordinator" | "president" | "vice_president" | "other";

export type StudentStatus = "invited" | "active" | "inactive" | "graduated" | "transferred";

export type ViewerGrant =
  | {
      readonly id: string;
      readonly role: "campus_admin";
      readonly campusId: string;
      readonly title: AdminTitle;
    }
  | {
      readonly id: string;
      readonly role: "super_admin";
      readonly campusId: null;
      readonly title: null;
    }
  | {
      readonly id: string;
      readonly role: "content_editor";
      readonly campusId: null;
      readonly title: null;
    };

export interface ViewerStudent {
  readonly id: string;
  readonly campusId: string;
  readonly rollNo: string;
  readonly status: StudentStatus;
  readonly batchId: string | null;
  readonly sectionId: string | null;
  readonly profileComplete: boolean;
}

export interface ViewerSessionInfo {
  readonly id: string;
  readonly createdAt: Date;
  readonly lastActiveAt: Date | null;
  readonly reauthAt: Date | null;
}

export interface AnonymousViewer {
  readonly authenticated: false;
  readonly userId: null;
  readonly emailVerified: false;
  readonly twoFactorEnabled: false;
  readonly grants: readonly [];
  readonly student?: undefined;
  readonly session?: undefined;
}

export interface AuthenticatedViewer {
  readonly authenticated: true;
  readonly userId: string;
  readonly email: string;
  readonly name: string;
  readonly emailVerified: boolean;
  readonly twoFactorEnabled: boolean;
  readonly session: ViewerSessionInfo;
  readonly student?: ViewerStudent;
  readonly grants: readonly ViewerGrant[];
}

export type Viewer = AnonymousViewer | AuthenticatedViewer;

export type Module =
  | "public"
  | "campus_public"
  | "practice"
  | "auth"
  | "activation"
  | "profile"
  | "directory"
  | "students"
  | "handles"
  | "manual_stats"
  | "leaderboards"
  | "open_source"
  | "work_items"
  | "review_notes"
  | "opportunities"
  | "events_clubs"
  | "blogs"
  | "academics"
  | "readiness"
  | "admin_team"
  | "tenancy"
  | "settings"
  | "imports"
  | "exports"
  | "audit"
  | "integrations"
  | "reports"
  | "meetings"
  | "products";

export type ScopeIntent = "read" | "write";

export type Action =
  | "public:read"
  | "public:update"
  | "campus_public:read"
  | "practice:read"
  | "practice:manage"
  | "auth:session_read"
  | "auth:session_revoke_own"
  | "auth:session_revoke_any"
  | "profile:read_own"
  | "profile:update_own"
  | "directory:read"
  | "students:read"
  | "students:create"
  | "students:update"
  | "students:deactivate"
  | "students:transfer"
  | "handles:update_own"
  | "handles:correct"
  | "manual_stats:submit"
  | "manual_stats:verify"
  | "leaderboards:read"
  | "open_source:read"
  | "open_source:disqualify"
  | "open_source:configure"
  | "work_items:read"
  | "work_items:mutate_own"
  | "work_items:verify"
  | "review_notes:read"
  | "review_notes:create"
  | "opportunities:read"
  | "opportunities:manage_campus"
  | "opportunities:manage_global"
  | "events_clubs:read"
  | "events_clubs:manage"
  | "blogs:read"
  | "blogs:create"
  | "blogs:update"
  | "blogs:delete"
  | "academics:read"
  | "academics:mutate"
  | "readiness:read"
  | "readiness:configure"
  | "readiness:snapshot_manage"
  | "admin_team:read"
  | "admin_team:manage"
  | "admin_team:handover"
  | "tenancy:read"
  | "tenancy:manage"
  | "settings:read"
  | "settings:configure"
  | "imports:students"
  | "imports:academics"
  | "exports:own_data"
  | "exports:list"
  | "audit:read"
  | "integrations:read"
  | "integrations:resync_own"
  | "integrations:resync_student"
  | "integrations:configure"
  | "reports:read"
  | "blogs:manage"
  | "meetings:read"
  | "meetings:manage"
  | "products:read"
  | "products:mutate_own"
  | "products:moderate"
  | "products:engage";

export type Capability =
  "anonymous" | "student" | "campus_admin" | "super_admin" | "content_editor";

export interface ResourceRef {
  readonly campusId?: string;
  readonly studentId?: string;
  readonly batchId?: string;
  readonly targetUserId?: string;
  readonly isVerifiedItem?: boolean;
  readonly isOwn?: boolean;
  readonly isGlobalTarget?: boolean;
  readonly allowCrossCampus?: boolean;
  readonly fields?: readonly string[];
}

export type DenyReason =
  | "unauthenticated"
  | "mfa_required"
  | "email_unverified"
  | "no_student_record"
  | "student_inactive"
  | "profile_incomplete"
  | "role_forbidden"
  | "campus_scope_mismatch"
  | "ownership_mismatch"
  | "cohort_scope_mismatch"
  | "field_forbidden"
  | "super_admin_only"
  | "self_verification_forbidden"
  | "self_grant_mutation_forbidden";

export type Decision =
  | {
      readonly allowed: true;
      readonly audience: Audience;
      readonly grantedBy: Capability;
      readonly reason: "allowed";
    }
  | {
      readonly allowed: false;
      readonly layer: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
      readonly reason: DenyReason;
      readonly message: string;
    };
