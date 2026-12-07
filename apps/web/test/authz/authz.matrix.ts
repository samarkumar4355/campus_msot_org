/**
 * Authorization Matrix specification (Prompt 5.5, plan.md §10.3, §17.1).
 * Every registered Server Action / Route Handler (`ACTION_REGISTRY`) and every route in
 * `ROUTE_MANIFEST` MUST have a row here. Missing rows fail `pnpm test:authz`.
 */
import type { Audience, Module } from "@campus-msot/core/authz";
import type { AuthzFixtureId } from "@campus-msot/core/authz/testing";

export type MatrixOutcome =
  | "allow"
  | "deny"
  | "404"
  | "redirect_login"
  | "redirect_practice"
  /** Member gate (Phase 10.3): incomplete profile → `/app/onboarding`. */
  | "redirect_onboarding"
  /** Member gate: a complete profile opening `/app/onboarding` → `/app`. */
  | "redirect_member_home";

export interface AuthzMatrixRow {
  readonly key: string;
  readonly kind: "action" | "route";
  readonly module: Module;
  readonly outcomes: Readonly<Record<AuthzFixtureId, MatrixOutcome>>;
  /** Keys that MUST NEVER appear in returned payloads for each audience. */
  readonly forbiddenKeys?: Readonly<Partial<Record<Audience, readonly string[]>>>;
  readonly notes?: string;
}

function outcomesForAll(outcome: MatrixOutcome): Readonly<Record<AuthzFixtureId, MatrixOutcome>> {
  return {
    anon: outcome,
    stuG1: outcome,
    stuG2: outcome,
    stuG3: outcome,
    stuJ1: outcome,
    caG: outcome,
    presG: outcome,
    caJ: outcome,
    sa: outcome,
  };
}

const PUBLIC_ALLOW_ALL = outcomesForAll("allow");
const RESERVED_PRACTICE_REDIRECT_ALL = outcomesForAll("redirect_practice");

const AUTH_REQUIRED_ACTION_OUTCOMES: Readonly<Record<AuthzFixtureId, MatrixOutcome>> = {
  anon: "deny",
  stuG1: "allow",
  stuG2: "allow",
  stuG3: "allow",
  stuJ1: "allow",
  caG: "allow",
  presG: "allow",
  caJ: "allow",
  sa: "allow",
};

/** HQ pages: anonymous → login, everyone but the Super Admin → permission page. */
const HQ_ROUTE_OUTCOMES: Readonly<Record<AuthzFixtureId, MatrixOutcome>> = {
  ...outcomesForAll("deny"),
  anon: "redirect_login",
  sa: "allow",
};

/** HQ Server Actions: only the Super Admin (with TOTP) is allowed. */
const HQ_ACTION_OUTCOMES: Readonly<Record<AuthzFixtureId, MatrixOutcome>> = {
  ...outcomesForAll("deny"),
  sa: "allow",
};

/** Campus-admin routes (`/admin/*`): Campus Admins on a campus allowed; Super Admin & students denied. */
const ADMIN_ROUTE_OUTCOMES: Readonly<Record<AuthzFixtureId, MatrixOutcome>> = {
  anon: "redirect_login",
  stuG1: "deny",
  stuG2: "deny",
  stuG3: "deny",
  stuJ1: "deny",
  caG: "allow",
  presG: "allow",
  caJ: "allow",
  sa: "deny",
};

/** Campus-manager actions (SGPA, blogs, meeting, handover): campus admins only; HQ is view-only. */
const CAMPUS_MANAGER_ACTION_OUTCOMES: Readonly<Record<AuthzFixtureId, MatrixOutcome>> = {
  ...outcomesForAll("deny"),
  caG: "allow",
  presG: "allow",
  caJ: "allow",
};

/** Campus-manager actions on a campus G record: campus J's admin is denied. */
const CAMPUS_G_MANAGER_ACTION_OUTCOMES: Readonly<Record<AuthzFixtureId, MatrixOutcome>> = {
  ...outcomesForAll("deny"),
  caG: "allow",
  presG: "allow",
};

/** Student management actions: Campus Admins (own campus) and Super Admin (all campuses) allowed. */
const STUDENT_ADMIN_AND_HQ_OUTCOMES: Readonly<Record<AuthzFixtureId, MatrixOutcome>> = {
  ...outcomesForAll("deny"),
  caG: "allow",
  presG: "allow",
  caJ: "allow",
  sa: "allow",
};

/** Own-handle actions (Phase 10.2): any active student, including a President/VP with a student record. */
const OWN_HANDLE_OUTCOMES: Readonly<Record<AuthzFixtureId, MatrixOutcome>> = {
  ...outcomesForAll("deny"),
  stuG1: "allow",
  stuG2: "allow",
  stuG3: "allow",
  stuJ1: "allow",
  presG: "allow",
};

export const STUDENT_MANAGEMENT_ACTION_KEYS = [
  "student.create",
  "student.update",
  "student.deactivate",
  "student.reactivate",
  "student.resend_activation",
] as const;

/** Phase 7.2 campus-structure actions (`hq-campus-actions.ts`), executed for real by the runner. */
export const HQ_STRUCTURE_ACTION_KEYS = [
  "campus.create",
  "campus.update",
  "campus.activate",
  "campus.deactivate",
  "campus.archive",
  "campus.restore",
  "session.create",
  "session.update",
  "session.set_current",
  "batch.create",
  "batch.update",
  "batch.year_set",
  "section.create",
  "section.rename",
  "section.delete",
] as const;

/** Phase 7.3 admin-management actions (`hq-admin-actions.ts`), executed for real by the runner. */
export const HQ_ADMIN_ACTION_KEYS = [
  "role.assign_student",
  "role.invite_staff",
  "role.revoke",
  "role.title_change",
] as const;

/** Phase 7.4 global-settings actions (`hq-settings-actions.ts`), executed for real by the runner. */
export const HQ_SETTINGS_ACTION_KEYS = [
  "settings.domain_add",
  "settings.domain_set_active",
  "settings.update_access",
  "settings.update_staleness",
  "settings.update_rate_limits",
  "settings.update_security",
  "settings.update_privacy",
] as const;

const CAMPUS_PUBLIC_FORBIDDEN_KEYS: readonly string[] = [
  "settings",
  "status",
  "createdAt",
  "updatedAt",
  "rollNo",
  "officialEmail",
  "phone",
  "userId",
  "resumeUrl",
  "deactivationReason",
];

const PUBLIC_API_FORBIDDEN_KEYS: readonly string[] = [
  "databaseUrl",
  "secret",
  "env",
  "password",
  "passwordHash",
  "backupCodes",
  "settings",
  "rollNo",
  "phone",
];

const ME_API_AUTHENTICATED_FORBIDDEN_KEYS: readonly string[] = [
  "password",
  "passwordHash",
  "secret",
  "backupCodes",
  "settings",
  "rollNo",
  "phone",
  "officialEmail",
  "resumeUrl",
  "deactivationReason",
  "privateNote",
];

const ACADEMIC_DETAIL_KEYS = ["semesters", "sgpa"];
const ALL_ACADEMIC_KEYS = ACADEMIC_DETAIL_KEYS;
export const ACADEMIC_FORBIDDEN_KEYS: Readonly<Record<Audience, readonly string[]>> = {
  anonymous: ALL_ACADEMIC_KEYS,
  members: ALL_ACADEMIC_KEYS,
  // Campus managers enter SGPA for their campus (HQ is view-only), so they read it.
  campus_admin_student: ["updatedBy", "password", "passwordHash", "secret"],
  campus_admin_staff: ["updatedBy", "password", "passwordHash", "secret"],
  self: ["updatedBy", "sessionId", "studentId"],
  super_admin: ["password", "passwordHash", "secret"],
};

const MATRIX_ROWS: readonly AuthzMatrixRow[] = [
  ...["route.hq.reports", "route.hq.report"].map((key) => ({
    key,
    kind: "route" as const,
    module: "reports" as const,
    outcomes: HQ_ROUTE_OUTCOMES,
  })),
  ...["route.admin.reports", "route.admin.report"].map((key) => ({
    key,
    kind: "route" as const,
    module: "reports" as const,
    outcomes: ADMIN_ROUTE_OUTCOMES,
  })),
  {
    key: "route.admin.followup",
    kind: "route",
    module: "students",
    outcomes: ADMIN_ROUTE_OUTCOMES,
  },
  { key: "route.admin.team", kind: "route", module: "admin_team", outcomes: ADMIN_ROUTE_OUTCOMES },
  { key: "route.admin.activity", kind: "route", module: "audit", outcomes: ADMIN_ROUTE_OUTCOMES },
  { key: "route.hq.audit", kind: "route", module: "audit", outcomes: HQ_ROUTE_OUTCOMES },
  ...[
    "route.app.opportunities",
    "route.app.opportunities_category",
    "route.app.opportunities_item",
    "route.app.opportunities_saved",
  ].map((key): AuthzMatrixRow => ({
    key,
    kind: "route",
    module: "opportunities",
    outcomes: { ...OWN_HANDLE_OUTCOMES, anon: "redirect_login" },
  })),
  {
    key: "opportunity.bookmark",
    kind: "action",
    module: "opportunities",
    outcomes: OWN_HANDLE_OUTCOMES,
  },
  ...[
    "route.admin.opportunities",
    "route.admin.opportunities_new",
    "route.admin.opportunities_detail",
  ].map((key) => ({
    key,
    kind: "route" as const,
    module: "opportunities" as const,
    outcomes: ADMIN_ROUTE_OUTCOMES,
  })),
  ...["route.hq.opportunities", "route.hq.opportunities_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "opportunities" as const,
    outcomes: HQ_ROUTE_OUTCOMES,
  })),
  ...["opportunity.create", "opportunity.update", "opportunity.status", "opportunity.delete"].map(
    (key) => ({
      key,
      kind: "action" as const,
      module: "opportunities" as const,
      outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
    }),
  ),
  {
    key: "route.app.events",
    kind: "route",
    module: "events_clubs",
    outcomes: { ...OWN_HANDLE_OUTCOMES, anon: "redirect_login" },
  },
  ...["route.admin.events", "route.admin.events_new", "route.admin.events_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "events_clubs" as const,
    outcomes: ADMIN_ROUTE_OUTCOMES,
  })),
  ...["route.hq.events", "route.hq.events_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "events_clubs" as const,
    outcomes: HQ_ROUTE_OUTCOMES,
  })),
  ...["event.create", "event.update", "event.delete"].map((key) => ({
    key,
    kind: "action" as const,
    module: "events_clubs" as const,
    outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
  })),
  ...["route.app.clubs", "route.app.club_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "events_clubs" as const,
    outcomes: { ...OWN_HANDLE_OUTCOMES, anon: "redirect_login" as const },
  })),
  ...["route.admin.clubs", "route.admin.clubs_new", "route.admin.clubs_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "events_clubs" as const,
    outcomes: ADMIN_ROUTE_OUTCOMES,
  })),
  ...["route.hq.clubs", "route.hq.clubs_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "events_clubs" as const,
    outcomes: HQ_ROUTE_OUTCOMES,
  })),
  ...["club.create", "club.update", "club.delete"].map((key) => ({
    key,
    kind: "action" as const,
    module: "events_clubs" as const,
    outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
  })),
  ...["club.join", "club.leave"].map((key) => ({
    key,
    kind: "action" as const,
    module: "events_clubs" as const,
    outcomes: OWN_HANDLE_OUTCOMES,
  })),
  ...["landing_card.create", "landing_card.update", "landing_card.delete"].map((key) => ({
    key,
    kind: "action" as const,
    module: "settings" as const,
    outcomes: HQ_ACTION_OUTCOMES,
  })),
  {
    key: "route.hq.readiness",
    kind: "route",
    module: "readiness",
    outcomes: HQ_ROUTE_OUTCOMES,
  },
  {
    key: "route.admin.readiness",
    kind: "route",
    module: "readiness",
    outcomes: ADMIN_ROUTE_OUTCOMES,
  },
  {
    key: "route.hq.readiness_snapshots",
    kind: "route",
    module: "readiness",
    outcomes: HQ_ROUTE_OUTCOMES,
  },
  { key: "snapshot.create", kind: "action", module: "readiness", outcomes: HQ_ACTION_OUTCOMES },
  { key: "snapshot.hide", kind: "action", module: "readiness", outcomes: HQ_ACTION_OUTCOMES },
  {
    key: "route.hq.readiness_config",
    kind: "route",
    module: "readiness",
    outcomes: HQ_ROUTE_OUTCOMES,
  },
  {
    key: "route.admin.readiness_config",
    kind: "route",
    module: "readiness",
    outcomes: ADMIN_ROUTE_OUTCOMES,
  },
  {
    key: "scoring.config_duplicate",
    kind: "action",
    module: "readiness",
    outcomes: HQ_ACTION_OUTCOMES,
  },
  { key: "scoring.config_save", kind: "action", module: "readiness", outcomes: HQ_ACTION_OUTCOMES },
  {
    key: "scoring.config_activate",
    kind: "action",
    module: "readiness",
    outcomes: HQ_ACTION_OUTCOMES,
  },
  {
    key: "scoring.config_preview",
    kind: "action",
    module: "readiness",
    outcomes: HQ_ACTION_OUTCOMES,
  },
  {
    key: "scoring.config_preview_all",
    kind: "action",
    module: "readiness",
    outcomes: HQ_ACTION_OUTCOMES,
  },
  {
    key: "scoring.config_preview_status",
    kind: "action",
    module: "readiness",
    outcomes: HQ_ACTION_OUTCOMES,
  },
  // SGPA: the campus manager enters it for their own campus; HQ reads every campus.
  ...["route.admin.academics", "route.admin.academics.import"].map((key) => ({
    key,
    kind: "route" as const,
    module: "academics" as const,
    outcomes: ADMIN_ROUTE_OUTCOMES,
  })),
  {
    key: "import.academic.preview",
    kind: "action",
    module: "imports",
    outcomes: CAMPUS_G_MANAGER_ACTION_OUTCOMES,
  },
  {
    key: "import.academic.apply",
    kind: "action",
    module: "imports",
    outcomes: { ...CAMPUS_G_MANAGER_ACTION_OUTCOMES, caJ: "404" },
  },
  { key: "route.hq.academics", kind: "route", module: "academics", outcomes: HQ_ROUTE_OUTCOMES },
  {
    key: "academic.grid.save",
    kind: "action",
    module: "academics",
    outcomes: { ...CAMPUS_G_MANAGER_ACTION_OUTCOMES, caJ: "404" },
  },
  {
    key: "academic.history",
    kind: "action",
    module: "academics",
    outcomes: { ...outcomesForAll("deny"), caG: "allow", presG: "allow", caJ: "404", sa: "allow" },
  },
  // President blogs (public) and the weekly presidents' meeting.
  ...["route.public.campus_blogs", "route.public.campus_blog_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "blogs" as const,
    outcomes: PUBLIC_ALLOW_ALL,
  })),
  ...["route.admin.blogs", "route.admin.blogs_new", "route.admin.blogs_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "blogs" as const,
    outcomes: ADMIN_ROUTE_OUTCOMES,
  })),
  ...["route.admin.meetings", "route.admin.meetings_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "meetings" as const,
    outcomes: ADMIN_ROUTE_OUTCOMES,
  })),
  { key: "route.hq.meetings", kind: "route", module: "meetings", outcomes: HQ_ROUTE_OUTCOMES },
  ...["blog.create", "blog.update", "blog.delete"].map((key) => ({
    key,
    kind: "action" as const,
    module: "blogs" as const,
    outcomes: CAMPUS_MANAGER_ACTION_OUTCOMES,
  })),
  ...["meeting.create", "meeting.update", "meeting.delete"].map((key) => ({
    key,
    kind: "action" as const,
    module: "meetings" as const,
    outcomes: CAMPUS_MANAGER_ACTION_OUTCOMES,
  })),
  // Products: members read every campus's products in /app, presidents in /admin, HQ in /hq.
  ...[
    "route.app.products",
    "route.app.products_new",
    "route.app.product_detail",
    "route.app.product_edit",
  ].map((key): AuthzMatrixRow => ({
    key,
    kind: "route",
    module: "products",
    outcomes: {
      anon: "redirect_login",
      stuG1: "allow",
      stuG2: "allow",
      stuG3: "allow",
      stuJ1: "allow",
      caG: "deny",
      presG: "allow",
      caJ: "deny",
      sa: "deny",
    },
  })),
  ...["route.admin.products", "route.admin.product_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "products" as const,
    outcomes: ADMIN_ROUTE_OUTCOMES,
  })),
  ...["route.hq.products", "route.hq.product_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "products" as const,
    outcomes: HQ_ROUTE_OUTCOMES,
  })),
  {
    key: "product.create",
    kind: "action",
    module: "products",
    outcomes: OWN_HANDLE_OUTCOMES,
    notes: "Students (and a president with a student record) add their own products.",
  },
  ...[
    "product.update",
    "product.visibility",
    "product.delete",
    "product.restore",
    "product.image_upload",
    "product.image_remove",
  ].map((key) => ({
    key,
    kind: "action" as const,
    module: "products" as const,
    outcomes: { ...AUTH_REQUIRED_ACTION_OUTCOMES, sa: "deny" as const },
    notes:
      "Probe seeds the viewer's own product (students) or one on the admin's campus; HQ is view-only.",
  })),
  ...[
    "product.vote",
    "product.review_save",
    "product.review_delete",
    "product.review_restore",
    "product.report",
  ].map((key) => ({
    key,
    kind: "action" as const,
    module: "products" as const,
    outcomes: OWN_HANDLE_OUTCOMES,
    notes: "Students (and a president with a student record) on someone else's product.",
  })),
  {
    key: "product.review_reply",
    kind: "action",
    module: "products",
    outcomes: OWN_HANDLE_OUTCOMES,
    notes: "Only the product owner replies; staff without a student record and HQ are denied.",
  },
  ...["product.review_visibility", "product.report_resolve"].map((key) => ({
    key,
    kind: "action" as const,
    module: "products" as const,
    outcomes: CAMPUS_MANAGER_ACTION_OUTCOMES,
    notes: "The president of the product owner's campus; HQ is view-only.",
  })),
  ...["team.handover", "team.revoke"].map((key) => ({
    key,
    kind: "action" as const,
    module: "admin_team" as const,
    outcomes: CAMPUS_MANAGER_ACTION_OUTCOMES,
  })),
  {
    key: "route.admin.rankings",
    kind: "route",
    module: "leaderboards",
    outcomes: ADMIN_ROUTE_OUTCOMES,
  },
  {
    key: "route.hq.rankings",
    kind: "route",
    module: "leaderboards",
    outcomes: HQ_ROUTE_OUTCOMES,
  },
  {
    key: "notification.read",
    kind: "action",
    module: "profile",
    outcomes: OWN_HANDLE_OUTCOMES,
    forbiddenKeys: { self: ["privateNote", "private_note", "emailSentAt", "eventKey"] },
  },
  ...["work.create", "work.submit", "work.withdraw", "work.edit", "work.delete"].map(
    (key): AuthzMatrixRow => ({
      key,
      kind: "action",
      module: "work_items",
      outcomes: OWN_HANDLE_OUTCOMES,
      forbiddenKeys: {
        self: ["privateNote", "private_note"],
        members: ["privateNote", "private_note", "mentorRating"],
      },
    }),
  ),
  {
    key: "manual_stats.submit",
    kind: "action",
    module: "manual_stats",
    outcomes: OWN_HANDLE_OUTCOMES,
  },
  ...[
    "github.verify_start",
    "external_account.verify",
    "external_account.unlink",
    "github.resync",
  ].map((key) => ({
    key,
    kind: "action" as const,
    module: "profile" as const,
    outcomes: OWN_HANDLE_OUTCOMES,
  })),
  { key: "api.github.callback", kind: "route", module: "profile", outcomes: OWN_HANDLE_OUTCOMES },
  {
    key: "pr.disqualify",
    kind: "action",
    module: "open_source",
    outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
  },
  {
    key: "oss.policy_activate",
    kind: "action",
    module: "open_source",
    outcomes: HQ_ACTION_OUTCOMES,
  },
  ...["route.app.oss", "route.app.oss_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "open_source" as const,
    outcomes: { ...OWN_HANDLE_OUTCOMES, anon: "redirect_login" as const },
  })),
  ...["route.admin.oss", "route.admin.oss_detail"].map((key) => ({
    key,
    kind: "route" as const,
    module: "open_source" as const,
    outcomes: ADMIN_ROUTE_OUTCOMES,
  })),
  ...["route.hq.oss", "route.hq.oss_detail", "route.hq.oss_policy"].map((key) => ({
    key,
    kind: "route" as const,
    module: "open_source" as const,
    outcomes: HQ_ROUTE_OUTCOMES,
  })),

  {
    key: "codeforces.resync_own",
    kind: "action",
    module: "profile",
    outcomes: OWN_HANDLE_OUTCOMES,
  },
  {
    key: "codeforces.resync_student",
    kind: "action",
    module: "students",
    outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
  },
  { key: "route.hq.jobs", kind: "route", module: "integrations", outcomes: HQ_ROUTE_OUTCOMES },
  { key: "jobs.retry", kind: "action", module: "integrations", outcomes: HQ_ACTION_OUTCOMES },
  // ── Public informational routes ────────────────────────────────────────────────────────────────
  { key: "route.public.home", kind: "route", module: "public", outcomes: PUBLIC_ALLOW_ALL },
  {
    key: "route.public.campus",
    kind: "route",
    module: "campus_public",
    outcomes: PUBLIC_ALLOW_ALL,
    forbiddenKeys: {
      anonymous: CAMPUS_PUBLIC_FORBIDDEN_KEYS,
      members: CAMPUS_PUBLIC_FORBIDDEN_KEYS,
      campus_admin_student: CAMPUS_PUBLIC_FORBIDDEN_KEYS,
      campus_admin_staff: CAMPUS_PUBLIC_FORBIDDEN_KEYS,
      super_admin: CAMPUS_PUBLIC_FORBIDDEN_KEYS,
    },
    notes: "Active campus public projector only; inactive campuses return 404.",
  },
  { key: "route.public.practice", kind: "route", module: "practice", outcomes: PUBLIC_ALLOW_ALL },
  {
    key: "route.public.practice_questions",
    kind: "route",
    module: "practice",
    outcomes: PUBLIC_ALLOW_ALL,
  },
  {
    key: "route.public.practice_roadmaps",
    kind: "route",
    module: "practice",
    outcomes: PUBLIC_ALLOW_ALL,
  },
  {
    key: "route.public.practice_category",
    kind: "route",
    module: "practice",
    outcomes: PUBLIC_ALLOW_ALL,
  },
  {
    key: "route.public.practice_topic",
    kind: "route",
    module: "practice",
    outcomes: PUBLIC_ALLOW_ALL,
  },
  {
    key: "route.public.blogs",
    kind: "route",
    module: "blogs",
    outcomes: PUBLIC_ALLOW_ALL,
  },
  {
    key: "route.public.blogs_new",
    kind: "route",
    module: "blogs",
    outcomes: PUBLIC_ALLOW_ALL,
  },
  {
    key: "route.public.blog_detail",
    kind: "route",
    module: "blogs",
    outcomes: PUBLIC_ALLOW_ALL,
  },
  {
    key: "route.public.blog_edit",
    kind: "route",
    module: "blogs",
    outcomes: PUBLIC_ALLOW_ALL,
  },
  {
    key: "route.public.events",
    kind: "route",
    module: "public",
    outcomes: PUBLIC_ALLOW_ALL,
    forbiddenKeys: {
      anonymous: ["campusId", "clubId", "createdBy", "updatedBy", "speakerConsent", "studentId"],
      members: ["campusId", "clubId", "createdBy", "updatedBy", "speakerConsent", "studentId"],
      campus_admin_student: ["campusId", "clubId", "createdBy", "updatedBy", "speakerConsent"],
      campus_admin_staff: ["campusId", "clubId", "createdBy", "updatedBy", "speakerConsent"],
      super_admin: ["campusId", "clubId", "createdBy", "updatedBy", "speakerConsent"],
    },
  },
  {
    key: "route.public.event_detail",
    kind: "route",
    module: "public",
    outcomes: PUBLIC_ALLOW_ALL,
    forbiddenKeys: {
      anonymous: ["campusId", "clubId", "createdBy", "updatedBy", "speakerConsent", "studentId"],
      members: ["campusId", "clubId", "createdBy", "updatedBy", "speakerConsent", "studentId"],
      campus_admin_student: ["campusId", "clubId", "createdBy", "updatedBy", "speakerConsent"],
      campus_admin_staff: ["campusId", "clubId", "createdBy", "updatedBy", "speakerConsent"],
      super_admin: ["campusId", "clubId", "createdBy", "updatedBy", "speakerConsent"],
    },
  },
  { key: "route.public.about", kind: "route", module: "public", outcomes: PUBLIC_ALLOW_ALL },
  { key: "route.public.help", kind: "route", module: "public", outcomes: PUBLIC_ALLOW_ALL },
  { key: "route.public.privacy", kind: "route", module: "public", outcomes: PUBLIC_ALLOW_ALL },
  { key: "route.public.terms", kind: "route", module: "public", outcomes: PUBLIC_ALLOW_ALL },

  // ── Public auth flow routes ────────────────────────────────────────────────────────────────────
  { key: "route.auth.activate", kind: "route", module: "activation", outcomes: PUBLIC_ALLOW_ALL },
  {
    key: "route.auth.activate_verify",
    kind: "route",
    module: "activation",
    outcomes: PUBLIC_ALLOW_ALL,
  },
  { key: "route.auth.login", kind: "route", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  { key: "route.auth.forgot_password", kind: "route", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  { key: "route.auth.reset_password", kind: "route", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  { key: "route.auth.set_password", kind: "route", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  { key: "route.auth.mfa_setup", kind: "route", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  { key: "route.auth.mfa_verify", kind: "route", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  { key: "route.auth.reauth", kind: "route", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  {
    key: "route.auth.staff_accept",
    kind: "route",
    module: "auth",
    outcomes: PUBLIC_ALLOW_ALL,
    notes: "Public staff-invite landing; the single-use token is the credential.",
  },

  // ── Reserved Interview Practice redirect routes ────────────────────────────────────────────────
  {
    key: "route.practice.reserved_ide",
    kind: "route",
    module: "practice",
    outcomes: RESERVED_PRACTICE_REDIRECT_ALL,
  },
  {
    key: "route.practice.reserved_ide_subpath",
    kind: "route",
    module: "practice",
    outcomes: RESERVED_PRACTICE_REDIRECT_ALL,
  },
  {
    key: "route.practice.reserved_mock_tests",
    kind: "route",
    module: "practice",
    outcomes: RESERVED_PRACTICE_REDIRECT_ALL,
  },
  {
    key: "route.practice.reserved_contests",
    kind: "route",
    module: "practice",
    outcomes: RESERVED_PRACTICE_REDIRECT_ALL,
  },
  {
    key: "route.practice.reserved_learn",
    kind: "route",
    module: "practice",
    outcomes: RESERVED_PRACTICE_REDIRECT_ALL,
  },

  // ── Private zones ──────────────────────────────────────────────────────────────────────────────
  {
    key: "route.zone.app",
    kind: "route",
    module: "profile",
    outcomes: {
      anon: "redirect_login",
      stuG1: "allow",
      stuG2: "allow",
      stuG3: "allow",
      stuJ1: "allow",
      caG: "deny",
      presG: "allow", // President is also an active student (CR-09, AC-ROLE-02)
      caJ: "deny",
      sa: "deny",
    },
  },
  {
    key: "route.app.profile",
    kind: "route",
    module: "profile",
    outcomes: {
      anon: "redirect_login",
      stuG1: "allow",
      stuG2: "allow",
      stuG3: "allow",
      stuJ1: "allow",
      caG: "deny",
      presG: "allow",
      caJ: "deny",
      sa: "deny",
    },
  },
  { key: "profile.save", kind: "action", module: "profile", outcomes: OWN_HANDLE_OUTCOMES },
  {
    key: "route.app.modal_dismiss",
    kind: "route",
    module: "profile",
    outcomes: { ...OWN_HANDLE_OUTCOMES, anon: "redirect_login" },
  },
  {
    key: "profile.regenerate_slug",
    kind: "action",
    module: "profile",
    outcomes: OWN_HANDLE_OUTCOMES,
  },
  ...["route.app.students", "route.app.student_profile", "route.app.student_profile_modal"].map(
    (key): AuthzMatrixRow => ({
      key,
      kind: "route",
      module: "directory",
      outcomes: {
        anon: "redirect_login",
        stuG1: "allow",
        stuG2: "allow",
        stuG3: "allow",
        stuJ1: "allow",
        caG: "deny",
        presG: "allow",
        caJ: "deny",
        sa: "deny",
      },
      forbiddenKeys: {
        members: [
          "rollNo",
          "roll_no",
          "officialEmail",
          "email",
          "phone",
          "userId",
          "resumeUrl",
          "cgpa",
          "activeBacklogs",
          "attendancePct",
          "tenthPct",
          "twelfthPct",
          "readiness",
          "pendingItems",
          "notes",
          "privateNote",
          "mentorRating",
        ],
      },
    }),
  ),
  ...[
    "route.app.readiness",
    "route.app.work",
    "route.app.work.new",
    "route.app.work.detail",
    "route.app.notifications",
  ].map((key): AuthzMatrixRow => ({
    key,
    kind: "route",
    module: key === "route.app.readiness" ? "readiness" : "work_items",
    outcomes: {
      anon: "redirect_login",
      stuG1: "allow",
      stuG2: "allow",
      stuG3: "allow",
      stuJ1: "allow",
      caG: "deny",
      presG: "allow",
      caJ: "deny",
      sa: "deny",
    },
  })),
  ...["route.app.programming", "route.app.programming_platform"].map((key): AuthzMatrixRow => ({
    key,
    kind: "route",
    module: "leaderboards",
    outcomes: {
      anon: "redirect_login",
      stuG1: "allow",
      stuG2: "allow",
      stuG3: "allow",
      stuJ1: "allow",
      caG: "deny",
      presG: "allow",
      caJ: "deny",
      sa: "deny",
    },
  })),
  {
    key: "route.app.onboarding",
    kind: "route",
    module: "profile",
    outcomes: {
      anon: "redirect_login",
      stuG1: "redirect_member_home",
      stuG2: "redirect_member_home",
      stuG3: "redirect_member_home",
      stuJ1: "redirect_member_home",
      caG: "deny",
      presG: "redirect_member_home",
      caJ: "deny",
      sa: "deny",
    },
    notes:
      "Fixture students are complete, so onboarding sends them to /app; incomplete students: INCOMPLETE_STUDENT_EXPECTATIONS.",
  },
  {
    key: "route.app.settings",
    kind: "route",
    module: "auth",
    outcomes: {
      anon: "redirect_login",
      stuG1: "allow",
      stuG2: "allow",
      stuG3: "allow",
      stuJ1: "allow",
      caG: "deny",
      presG: "allow",
      caJ: "deny",
      sa: "deny",
    },
    notes: "Own sessions only; another user's session id → 404 (tamper test in the runner).",
  },
  {
    key: "route.zone.admin",
    kind: "route",
    module: "students",
    outcomes: {
      anon: "redirect_login",
      stuG1: "deny",
      stuG2: "deny",
      stuG3: "deny",
      stuJ1: "deny",
      caG: "allow",
      presG: "allow",
      caJ: "allow",
      sa: "deny",
    },
  },
  {
    key: "route.admin.students",
    kind: "route",
    module: "students",
    outcomes: ADMIN_ROUTE_OUTCOMES,
    forbiddenKeys: {
      campus_admin_student: [
        "phone",
        "userId",
        "deactivatedAt",
        "deactivationReason",
        ...ACADEMIC_FORBIDDEN_KEYS.campus_admin_student,
      ],
      campus_admin_staff: ["userId", ...ACADEMIC_FORBIDDEN_KEYS.campus_admin_staff],
    },
    notes: "Own campus implicit; ?campusId=<other> is rejected (403) and audited as authz.denied.",
  },
  {
    key: "route.admin.students_new",
    kind: "route",
    module: "students",
    outcomes: ADMIN_ROUTE_OUTCOMES,
    notes: "Own campus implicit.",
  },
  {
    key: "route.admin.student_detail",
    kind: "route",
    module: "students",
    outcomes: ADMIN_ROUTE_OUTCOMES,
    forbiddenKeys: {
      campus_admin_student: ["phone", "userId", "deactivatedAt", "deactivationReason"],
      campus_admin_staff: ["userId"],
    },
    notes: "Own campus only; another campus student returns 404.",
  },
  {
    key: "route.zone.hq",
    kind: "route",
    module: "tenancy",
    outcomes: {
      anon: "redirect_login",
      stuG1: "deny",
      stuG2: "deny",
      stuG3: "deny",
      stuJ1: "deny",
      caG: "deny",
      presG: "deny",
      caJ: "deny",
      sa: "allow",
    },
  },

  {
    key: "route.hq.campuses",
    kind: "route",
    module: "tenancy",
    outcomes: HQ_ROUTE_OUTCOMES,
    notes: "Campus list; the campus selector filters only (DS-5).",
  },
  {
    key: "route.hq.campus",
    kind: "route",
    module: "tenancy",
    outcomes: HQ_ROUTE_OUTCOMES,
  },
  {
    key: "route.hq.admins",
    kind: "route",
    module: "admin_team",
    outcomes: HQ_ROUTE_OUTCOMES,
  },
  {
    key: "route.hq.students",
    kind: "route",
    module: "students",
    outcomes: HQ_ROUTE_OUTCOMES,
    forbiddenKeys: {
      super_admin: ["password", "passwordHash", "secret", "backupCodes"],
    },
    notes: "All campuses; top-bar campus filter never narrows Scope (DS-5).",
  },
  {
    key: "route.hq.campus_overview",
    kind: "route",
    module: "students",
    outcomes: HQ_ROUTE_OUTCOMES,
    notes: "Read-only selected-campus overview; HQ Scope remains all.",
  },
  {
    key: "route.hq.student_detail",
    kind: "route",
    module: "students",
    outcomes: HQ_ROUTE_OUTCOMES,
    forbiddenKeys: {
      super_admin: ["password", "passwordHash", "secret", "backupCodes"],
    },
    notes: "HQ detail view including Profile & Roster + Activity + Transfer.",
  },
  {
    key: "route.hq.settings",
    kind: "route",
    module: "settings",
    outcomes: HQ_ROUTE_OUTCOMES,
  },
  {
    key: "route.hq.settings_landing",
    kind: "route",
    module: "settings",
    outcomes: HQ_ROUTE_OUTCOMES,
  },
  {
    key: "route.hq.settings_privacy",
    kind: "route",
    module: "settings",
    outcomes: HQ_ROUTE_OUTCOMES,
  },

  // ── API endpoints ──────────────────────────────────────────────────────────────────────────────
  { key: "route.api.ready", kind: "route", module: "public", outcomes: PUBLIC_ALLOW_ALL },
  {
    key: "route.api.health",
    kind: "route",
    module: "public",
    outcomes: PUBLIC_ALLOW_ALL,
    forbiddenKeys: {
      anonymous: PUBLIC_API_FORBIDDEN_KEYS,
      members: PUBLIC_API_FORBIDDEN_KEYS,
      campus_admin_student: PUBLIC_API_FORBIDDEN_KEYS,
      campus_admin_staff: PUBLIC_API_FORBIDDEN_KEYS,
      super_admin: PUBLIC_API_FORBIDDEN_KEYS,
    },
  },
  {
    key: "route.api.auth",
    kind: "route",
    module: "auth",
    outcomes: PUBLIC_ALLOW_ALL,
    forbiddenKeys: {
      anonymous: PUBLIC_API_FORBIDDEN_KEYS,
      members: PUBLIC_API_FORBIDDEN_KEYS,
      campus_admin_student: PUBLIC_API_FORBIDDEN_KEYS,
      campus_admin_staff: PUBLIC_API_FORBIDDEN_KEYS,
      super_admin: PUBLIC_API_FORBIDDEN_KEYS,
    },
  },
  {
    key: "api.me.get",
    kind: "route",
    module: "auth",
    outcomes: AUTH_REQUIRED_ACTION_OUTCOMES,
    forbiddenKeys: {
      anonymous: ["userId", "email", "grants", "student", ...ME_API_AUTHENTICATED_FORBIDDEN_KEYS],
      members: ME_API_AUTHENTICATED_FORBIDDEN_KEYS,
      campus_admin_student: ME_API_AUTHENTICATED_FORBIDDEN_KEYS,
      campus_admin_staff: ME_API_AUTHENTICATED_FORBIDDEN_KEYS,
      super_admin: ME_API_AUTHENTICATED_FORBIDDEN_KEYS,
    },
  },
  {
    key: "api.blogs",
    kind: "route",
    module: "blogs",
    outcomes: PUBLIC_ALLOW_ALL,
    forbiddenKeys: {
      anonymous: PUBLIC_API_FORBIDDEN_KEYS,
      members: PUBLIC_API_FORBIDDEN_KEYS,
      campus_admin_student: PUBLIC_API_FORBIDDEN_KEYS,
      campus_admin_staff: PUBLIC_API_FORBIDDEN_KEYS,
      super_admin: PUBLIC_API_FORBIDDEN_KEYS,
    },
  },
  {
    key: "api.blogs.item",
    kind: "route",
    module: "blogs",
    outcomes: PUBLIC_ALLOW_ALL,
    forbiddenKeys: {
      anonymous: PUBLIC_API_FORBIDDEN_KEYS,
      members: PUBLIC_API_FORBIDDEN_KEYS,
      campus_admin_student: PUBLIC_API_FORBIDDEN_KEYS,
      campus_admin_staff: PUBLIC_API_FORBIDDEN_KEYS,
      super_admin: PUBLIC_API_FORBIDDEN_KEYS,
    },
  },
  {
    key: "route.admin.students_import",
    kind: "route",
    module: "imports",
    outcomes: ADMIN_ROUTE_OUTCOMES,
    notes: "Own campus implicit (from the grant).",
  },
  {
    key: "route.admin.import_job",
    kind: "route",
    module: "imports",
    outcomes: ADMIN_ROUTE_OUTCOMES,
    notes: "Own campus jobs only; another campus's job id returns 404.",
  },
  {
    key: "route.hq.import_job",
    kind: "route",
    module: "imports",
    outcomes: HQ_ROUTE_OUTCOMES,
  },
  {
    key: "api.imports.report",
    kind: "route",
    module: "imports",
    outcomes: { ...STUDENT_ADMIN_AND_HQ_OUTCOMES, caJ: "404" },
    notes:
      "Report of a campus-G job: campus G admins and HQ download it; campus J admin gets 404; students 403; anonymous 401.",
  },
  {
    key: "api.exports.csv",
    kind: "route",
    module: "exports",
    outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
    notes:
      "Students and anonymous denied; campus admins export own campus + audience columns; HQ exports all/filtered.",
  },
  {
    key: "api.exports.options",
    kind: "route",
    module: "exports",
    outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
  },
  {
    key: "api.exports.own",
    kind: "route",
    module: "exports",
    outcomes: {
      ...outcomesForAll("deny"),
      stuG1: "allow",
      stuG2: "allow",
      stuG3: "allow",
      stuJ1: "allow",
      presG: "allow",
    },
    notes:
      "Only a linked active student exports their own data; grants do not allow another student's export.",
  },
  {
    key: "api.exports.pdf",
    kind: "route",
    module: "exports",
    outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
  },
  {
    key: "api.exports.notices",
    kind: "route",
    module: "exports",
    outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
  },
  {
    key: "api.exports.status",
    kind: "route",
    module: "exports",
    outcomes: { ...outcomesForAll("404"), anon: "deny", caG: "allow" },
    notes: "Requester-only; even HQ cannot read another user's job.",
  },
  {
    key: "api.exports.download",
    kind: "route",
    module: "exports",
    outcomes: { ...outcomesForAll("404"), anon: "deny", caG: "allow" },
    notes: "Requester-only; even HQ cannot download another user's PDF.",
  },

  // ── Phase 4 Server Actions ─────────────────────────────────────────────────────────────────────
  { key: "auth.login", kind: "action", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  {
    key: "auth.activation_request",
    kind: "action",
    module: "activation",
    outcomes: PUBLIC_ALLOW_ALL,
  },
  {
    key: "auth.activation_verify",
    kind: "action",
    module: "activation",
    outcomes: PUBLIC_ALLOW_ALL,
  },
  {
    key: "auth.logout",
    kind: "action",
    module: "auth",
    outcomes: AUTH_REQUIRED_ACTION_OUTCOMES,
  },
  { key: "auth.forgot_password", kind: "action", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  { key: "auth.reset_password", kind: "action", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  { key: "auth.set_password", kind: "action", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  {
    key: "auth.mfa_enable",
    kind: "action",
    module: "auth",
    outcomes: AUTH_REQUIRED_ACTION_OUTCOMES,
  },
  {
    key: "auth.mfa_verify_setup",
    kind: "action",
    module: "auth",
    outcomes: AUTH_REQUIRED_ACTION_OUTCOMES,
  },
  { key: "auth.mfa_verify_login", kind: "action", module: "auth", outcomes: PUBLIC_ALLOW_ALL },
  {
    key: "auth.reauth",
    kind: "action",
    module: "auth",
    outcomes: AUTH_REQUIRED_ACTION_OUTCOMES,
  },
  // Phase 6.4 session management: self only (the server-side viewer's user id).
  {
    key: "auth.session_revoke",
    kind: "action",
    module: "auth",
    outcomes: AUTH_REQUIRED_ACTION_OUTCOMES,
    notes: "Foreign or unknown session id → 404 NotFoundError.",
  },
  {
    key: "auth.sessions_revoke_all",
    kind: "action",
    module: "auth",
    outcomes: AUTH_REQUIRED_ACTION_OUTCOMES,
  },
  {
    key: "auth.password_change",
    kind: "action",
    module: "auth",
    outcomes: AUTH_REQUIRED_ACTION_OUTCOMES,
    notes: "Also requires sign-in or /reauth within 15 minutes and the current password.",
  },
  // ── Phase 7.2 HQ campus structure (Super Admin only; campus admins and students denied) ──────────
  ...HQ_STRUCTURE_ACTION_KEYS.map((key): AuthzMatrixRow => ({
    key,
    kind: "action",
    module: "tenancy",
    outcomes: HQ_ACTION_OUTCOMES,
    notes:
      "Executed for real per fixture (hq-probes.ts); a campus admin naming another campus's ids is denied (403).",
  })),
  // ── Phase 7.3 admin management (Super Admin only, fresh re-auth; self-changes refused) ─────────
  ...HQ_ADMIN_ACTION_KEYS.map((key): AuthzMatrixRow => ({
    key,
    kind: "action",
    module: "admin_team",
    outcomes: HQ_ACTION_OUTCOMES,
    notes: "Executed for real per fixture (hq-probes.ts). Changing one's own grant → 403.",
  })),
  {
    key: "auth.staff_invite_accept",
    kind: "action",
    module: "auth",
    outcomes: PUBLIC_ALLOW_ALL,
    notes: "Public; each fixture accepts its own fresh invite (executed for real).",
  },
  // ── Phase 7.4 global settings (Super Admin only, fresh re-auth) ────────────────────────────────
  ...HQ_SETTINGS_ACTION_KEYS.map((key): AuthzMatrixRow => ({
    key,
    kind: "action",
    module: "settings",
    outcomes: HQ_ACTION_OUTCOMES,
    notes: "Executed for real per fixture (hq-probes.ts).",
  })),
  // ── Phase 8.3 student management (Campus Admins + Super Admin; transfer HQ-only) ────────────────
  ...STUDENT_MANAGEMENT_ACTION_KEYS.map((key): AuthzMatrixRow => ({
    key,
    kind: "action",
    module: "students",
    outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
    notes: "Executed for real per fixture (student-probes.ts); cross-campus target → 404/403.",
  })),
  {
    key: "student.transfer",
    kind: "action",
    module: "students",
    outcomes: HQ_ACTION_OUTCOMES,
    notes: "HQ-only cross-campus transfer; Campus Admins denied (403).",
  },

  // ── Phase 9 student CSV import Server Actions ───────────────────────────────────────────────────
  ...(["import.dry_run", "import.apply", "import.activation_send"] as const).map((key) => ({
    key,
    kind: "action" as const,
    module: "imports" as const,
    outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
    notes:
      "Campus admins on their own campus (probe targets it), HQ on a chosen campus; students and anonymous denied. Another campus's job → 404 (tested separately).",
  })),

  // ── Phase 10.2 platform handles ─────────────────────────────────────────────────────────────────
  ...(["handle.link", "handle.unlink"] as const).map((key) => ({
    key,
    kind: "action" as const,
    module: "handles" as const,
    outcomes: OWN_HANDLE_OUTCOMES,
    notes:
      "Own record only (from the session); staff without a student record and HQ are denied (handle-probes.ts).",
  })),
  ...(["student.handle_correct", "handle.conflict_resolve"] as const).map((key) => ({
    key,
    kind: "action" as const,
    module: "handles" as const,
    outcomes: STUDENT_ADMIN_AND_HQ_OUTCOMES,
    notes:
      "Campus admins on their own campus, HQ on any; students denied. Another campus's student → 404 (tested separately).",
  })),

  // ── Phase 10.3 onboarding wizard (own profile; allowed while incomplete) ──────────────────────
  ...(["onboarding.save_required", "onboarding.save_optional", "onboarding.finish"] as const).map(
    (key) => ({
      key,
      kind: "action" as const,
      module: "profile" as const,
      outcomes: OWN_HANDLE_OUTCOMES,
      notes:
        "Own record only (from the session). Staff without a student record and HQ are denied (onboarding-probes.ts).",
    }),
  ),
] as const;

/**
 * Incomplete-student fixture (Phase 10.3, AC-AUTH-05): `stuG3` with `profile_completed_at` cleared.
 * Every member page except onboarding and settings redirects to onboarding; onboarding, settings,
 * handle and practice/public access keep working; gated member capabilities are refused.
 */
export const INCOMPLETE_STUDENT_EXPECTATIONS: {
  readonly routes: Readonly<Record<string, MatrixOutcome>>;
  readonly actions: Readonly<Record<string, MatrixOutcome>>;
} = {
  routes: {
    "route.zone.app": "redirect_onboarding",
    "route.app.onboarding": "allow",
    "route.app.profile": "redirect_onboarding",
    "route.app.readiness": "redirect_onboarding",
    "route.app.settings": "allow",
    "route.app.programming": "redirect_onboarding",
    "route.app.programming_platform": "redirect_onboarding",
    "route.app.events": "redirect_onboarding",
    "route.app.clubs": "redirect_onboarding",
    "route.app.club_detail": "redirect_onboarding",
    "route.app.students": "redirect_onboarding",
    "route.app.student_profile": "redirect_onboarding",
    "route.app.student_profile_modal": "redirect_onboarding",
  },
  actions: {
    "onboarding.save_required": "allow",
    "onboarding.save_optional": "allow",
    "onboarding.finish": "allow",
    "profile.save": "allow",
    "handle.link": "allow",
    "handle.unlink": "allow",
    "student.update": "deny",
  },
};

export interface MatrixCoverageCheckInput {
  readonly registeredActionKeys: readonly string[];
  readonly routeKeys: readonly string[];
  readonly matrix: readonly AuthzMatrixRow[];
}

/** Verify every registered action and every route manifest entry has a unique matrix row. */
export function assertMatrixCoverage(input: MatrixCoverageCheckInput): void {
  const seen = new Map<string, AuthzMatrixRow>();
  const duplicates: string[] = [];

  for (const row of input.matrix) {
    if (seen.has(row.key)) {
      duplicates.push(row.key);
    }
    seen.set(row.key, row);
  }

  const missingActions = input.registeredActionKeys.filter((key) => !seen.has(key));
  const missingRoutes = input.routeKeys.filter((key) => !seen.has(key));

  const problems: string[] = [];
  if (duplicates.length > 0) {
    problems.push(`Duplicate authz.matrix.ts rows: ${duplicates.join(", ")}`);
  }
  if (missingActions.length > 0) {
    problems.push(`Registered actions missing from authz.matrix.ts: ${missingActions.join(", ")}`);
  }
  if (missingRoutes.length > 0) {
    problems.push(`Manifest routes missing from authz.matrix.ts: ${missingRoutes.join(", ")}`);
  }

  if (problems.length > 0) {
    throw new Error(problems.join(" | "));
  }
}

/**
 * HQ is view-only for campus work (campus managers run their campus): the Super Admin is denied
 * these writes. HQ keeps campus structure, admin grants, settings, readiness rules and transfers.
 */
export const HQ_VIEW_ONLY_ACTION_KEYS: ReadonlySet<string> = new Set([
  "club.create",
  "club.update",
  "club.delete",
  "codeforces.resync_student",
  "event.create",
  "event.update",
  "event.delete",
  "handle.conflict_resolve",
  "import.activation_send",
  "import.apply",
  "import.dry_run",
  "opportunity.create",
  "opportunity.update",
  "opportunity.delete",
  "opportunity.status",
  "pr.disqualify",
  "student.create",
  "student.update",
  "student.deactivate",
  "student.reactivate",
  "student.resend_activation",
  "student.handle_correct",
]);

export const AUTHZ_MATRIX: readonly AuthzMatrixRow[] = MATRIX_ROWS.map((row) =>
  HQ_VIEW_ONLY_ACTION_KEYS.has(row.key)
    ? { ...row, outcomes: { ...row.outcomes, sa: "deny" }, notes: "HQ is view-only." }
    : row,
);
