import { getTableColumns, getTableName, is, Table } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

import { schema } from "@campus-msot/db";

import { MfaRequiredError, type ActiveGrant, type ActiveSession } from "../auth";
import {
  ANONYMOUS_VIEWER,
  AUTHZ_ERROR_HTTP_STATUS,
  FIELD_REGISTRY,
  Forbidden,
  ForbiddenError,
  NotFound,
  NotFoundError,
  ProfileIncomplete,
  ProfileIncompleteError,
  Unauthenticated,
  UnauthenticatedError,
  ValidationError,
  allowedKeysFor,
  can,
  computeProfileComplete,
  project,
  resolveViewerFromSession,
  scopeFor,
  toAuthzHttpStatus,
  type AuthenticatedViewer,
  type Scope,
} from "./index";

const CAMPUS_G = "01900000-0000-7000-8000-000000000001";
const CAMPUS_J = "01900000-0000-7000-8000-000000000002";
const BATCH_G1 = "01900000-0000-7000-8000-000000000011";
const BATCH_G2 = "01900000-0000-7000-8000-000000000012";

function makeStudentViewer(overrides: Partial<AuthenticatedViewer> = {}): AuthenticatedViewer {
  const base: AuthenticatedViewer = {
    authenticated: true,
    userId: "user-stu-1",
    email: "stu1@students.mirai.test",
    name: "DEMO Student 001",
    emailVerified: true,
    twoFactorEnabled: false,
    session: {
      id: "sess-1",
      createdAt: new Date("2026-11-27T08:00:00Z"),
      lastActiveAt: new Date("2026-11-27T09:30:00Z"),
      reauthAt: null,
    },
    student: {
      id: "stu-1",
      campusId: CAMPUS_G,
      rollNo: "MSOT-G-001",
      status: "active",
      batchId: BATCH_G1,
      sectionId: "sec-a",
      profileComplete: true,
    },
    grants: [],
  };
  return { ...base, ...overrides };
}

function makeCampusAdmin(
  title: "campus_manager" | "president" | "vice_president" = "campus_manager",
  campusId = CAMPUS_G,
  withStudent = false,
): AuthenticatedViewer {
  return {
    authenticated: true,
    userId: "user-ca-1",
    email: "ca@staff.mirai.test",
    name: "Campus Admin",
    emailVerified: true,
    twoFactorEnabled: false,
    session: {
      id: "sess-ca-1",
      createdAt: new Date("2026-11-27T09:00:00Z"),
      lastActiveAt: new Date("2026-11-27T09:30:00Z"),
      reauthAt: null,
    },
    ...(withStudent
      ? {
          student: {
            id: "stu-pres-1",
            campusId,
            rollNo: "MSOT-G-999",
            status: "active",
            batchId: BATCH_G1,
            sectionId: "sec-a",
            profileComplete: false,
          },
        }
      : {}),
    grants: [{ id: "grant-ca-1", role: "campus_admin", campusId, title }],
  };
}

function makeSuperAdmin(twoFactorEnabled = true): AuthenticatedViewer {
  return {
    authenticated: true,
    userId: "user-sa-1",
    email: "sa@staff.mirai.test",
    name: "Super Admin",
    emailVerified: true,
    twoFactorEnabled,
    session: {
      id: "sess-sa-1",
      createdAt: new Date("2026-11-27T09:00:00Z"),
      lastActiveAt: new Date("2026-11-27T09:30:00Z"),
      reauthAt: new Date("2026-11-27T09:30:00Z"),
    },
    grants: [{ id: "grant-sa-1", role: "super_admin", campusId: null, title: null }],
  };
}

function makeContentEditor(): AuthenticatedViewer {
  return {
    authenticated: true,
    userId: "user-editor-1",
    email: "editor@staff.mirai.test",
    name: "Content Editor",
    emailVerified: true,
    twoFactorEnabled: false,
    session: {
      id: "sess-ed-1",
      createdAt: new Date("2026-11-27T09:00:00Z"),
      lastActiveAt: new Date("2026-11-27T09:30:00Z"),
      reauthAt: null,
    },
    grants: [{ id: "grant-ed-1", role: "content_editor", campusId: null, title: null }],
  };
}

describe("Branded Scope type safety", () => {
  it("prevents constructing a Scope outside the authz module at compile time", async () => {
    const sa = makeSuperAdmin();
    const validScope: Scope = await scopeFor(sa, "students", "read");
    expect(validScope.campusIds).toBe("all");
    expect(validScope.audience).toBe("super_admin");

    // @ts-expect-error Scope is branded and cannot be constructed directly outside authz
    const forged: Scope = { campusIds: "all", audience: "super_admin" };
    expect(forged.campusIds).toBe("all");

    // @ts-expect-error Campus-scoped literal cannot satisfy branded Scope
    const forgedCampus: Scope = { campusIds: [CAMPUS_G], audience: "campus_admin_staff" };
    expect(forgedCampus.campusIds).toEqual([CAMPUS_G]);
  });
});

describe("Typed authz errors and HTTP status mappings", () => {
  it("maps Unauthenticated, Forbidden, NotFound, ProfileIncomplete, ValidationError to 401/403/404/409/422", () => {
    expect(AUTHZ_ERROR_HTTP_STATUS).toEqual({
      UNAUTHENTICATED: 401,
      FORBIDDEN: 403,
      NOT_FOUND: 404,
      PROFILE_INCOMPLETE: 409,
      VALIDATION_ERROR: 422,
    });

    expect(new UnauthenticatedError()).toBeInstanceOf(Unauthenticated);
    expect(new ForbiddenError()).toBeInstanceOf(Forbidden);
    expect(new NotFoundError()).toBeInstanceOf(NotFound);
    expect(new ProfileIncompleteError()).toBeInstanceOf(ProfileIncomplete);

    expect(toAuthzHttpStatus(new UnauthenticatedError())).toBe(401);
    expect(toAuthzHttpStatus(new ForbiddenError())).toBe(403);
    expect(toAuthzHttpStatus(new NotFoundError())).toBe(404);
    expect(toAuthzHttpStatus(new ProfileIncompleteError())).toBe(409);
    expect(
      toAuthzHttpStatus(new ValidationError("bad", [{ path: "url", message: "https required" }])),
    ).toBe(422);
    expect(toAuthzHttpStatus(new MfaRequiredError("enroll"))).toBe(403);
    expect(toAuthzHttpStatus(new Error("unexpected"))).toBe(500);
  });
});

describe("plan.md §4.4 decision layers in can()", () => {
  it("Layer 1: rejects anonymous, unverified email, missing/inactive student, and un-enrolled SA", () => {
    expect(can(ANONYMOUS_VIEWER, "public:read")).toMatchObject({
      allowed: true,
      audience: "anonymous",
    });
    expect(can(ANONYMOUS_VIEWER, "campus_public:read")).toMatchObject({
      allowed: true,
      audience: "anonymous",
    });
    expect(can(ANONYMOUS_VIEWER, "practice:read")).toMatchObject({
      allowed: true,
      audience: "anonymous",
    });
    expect(can(null, "directory:read")).toMatchObject({
      allowed: false,
      layer: 1,
      reason: "unauthenticated",
    });

    const unverified = makeStudentViewer({ emailVerified: false });
    expect(can(unverified, "directory:read")).toMatchObject({
      allowed: false,
      layer: 1,
      reason: "email_unverified",
    });

    const noStudent = makeStudentViewer({ student: undefined });
    expect(can(noStudent, "directory:read")).toMatchObject({
      allowed: false,
      layer: 1,
      reason: "no_student_record",
    });

    const inactive = makeStudentViewer({
      student: { ...makeStudentViewer().student!, status: "graduated" },
    });
    expect(can(inactive, "directory:read")).toMatchObject({
      allowed: false,
      layer: 1,
      reason: "student_inactive",
    });

    const saNoMfa = makeSuperAdmin(false);
    expect(can(saNoMfa, "tenancy:read")).toMatchObject({
      allowed: false,
      layer: 1,
      reason: "mfa_required",
    });
  });

  it("Layer 2: enforces profile gate on member modules while keeping onboarding/practice/admin open", () => {
    const incomplete = makeStudentViewer({
      student: { ...makeStudentViewer().student!, profileComplete: false },
    });

    expect(can(incomplete, "directory:read")).toMatchObject({
      allowed: false,
      layer: 2,
      reason: "profile_incomplete",
    });
    expect(can(incomplete, "leaderboards:read")).toMatchObject({
      allowed: false,
      layer: 2,
      reason: "profile_incomplete",
    });
    expect(can(incomplete, "profile:update_own", { studentId: "stu-1" })).toMatchObject({
      allowed: true,
      audience: "self",
    });
    expect(can(incomplete, "practice:read")).toMatchObject({ allowed: true });

    // President with incomplete profile can still use campus_admin console actions
    const presIncomplete = makeCampusAdmin("president", CAMPUS_G, true);
    expect(can(presIncomplete, "students:read", { campusId: CAMPUS_G })).toMatchObject({
      allowed: true,
      audience: "campus_admin_staff",
      grantedBy: "campus_admin",
    });
  });

  it("Layer 3: enforces role permissions and DS-6 content_editor boundary", () => {
    const stu = makeStudentViewer();
    expect(can(stu, "students:create", { campusId: CAMPUS_G })).toMatchObject({
      allowed: false,
      layer: 3,
      reason: "role_forbidden",
    });

    const editor = makeContentEditor();
    expect(can(editor, "practice:manage")).toMatchObject({
      allowed: true,
      grantedBy: "content_editor",
    });
    expect(can(editor, "students:read", { campusId: CAMPUS_G })).toMatchObject({
      allowed: false,
      layer: 3,
      reason: "role_forbidden",
    });
    expect(can(editor, "directory:read")).toMatchObject({
      allowed: false,
      layer: 3,
      reason: "role_forbidden",
    });
  });

  it("Layer 4: enforces tenant campus scope for campus_admin and students", () => {
    const caG = makeCampusAdmin("campus_manager", CAMPUS_G);
    expect(can(caG, "students:read", { campusId: CAMPUS_G })).toMatchObject({ allowed: true });
    expect(can(caG, "students:read", { campusId: CAMPUS_J })).toMatchObject({
      allowed: false,
      layer: 4,
      reason: "campus_scope_mismatch",
    });

    const stuG = makeStudentViewer();
    expect(
      can(stuG, "directory:read", { campusId: CAMPUS_J, allowCrossCampus: false }),
    ).toMatchObject({
      allowed: false,
      layer: 4,
      reason: "campus_scope_mismatch",
    });
    expect(
      can(stuG, "directory:read", { campusId: CAMPUS_J, allowCrossCampus: true }),
    ).toMatchObject({
      allowed: true,
    });
  });

  it("Layer 5: enforces ownership scope for student mutations and private reads", () => {
    const stu = makeStudentViewer();
    expect(can(stu, "profile:update_own", { studentId: "stu-1" })).toMatchObject({
      allowed: true,
      audience: "self",
    });
    expect(can(stu, "profile:update_own", { studentId: "stu-2" })).toMatchObject({
      allowed: false,
      layer: 5,
      reason: "ownership_mismatch",
    });
    expect(can(stu, "academics:read", { studentId: "stu-2" })).toMatchObject({
      allowed: false,
      layer: 5,
      reason: "ownership_mismatch",
    });
    expect(can(stu, "auth:session_revoke_own", { targetUserId: "user-stu-2" })).toMatchObject({
      allowed: false,
      layer: 5,
      reason: "ownership_mismatch",
    });
  });

  it("Leaderboard & OSS reads are open to students of every campus and batch", () => {
    const stu = makeStudentViewer();
    for (const action of ["leaderboards:read", "open_source:read"] as const) {
      expect(can(stu, action, { campusId: CAMPUS_G, batchId: BATCH_G2 })).toMatchObject({
        allowed: true,
        audience: "members",
      });
      expect(can(stu, action, { campusId: CAMPUS_J })).toMatchObject({ allowed: true });
    }
  });

  it("Layer 7: denies explicit requests for fields outside the viewer audience", () => {
    const stu = makeStudentViewer();
    expect(
      can(stu, "directory:read", { campusId: CAMPUS_G, fields: ["fullName", "track"] }),
    ).toMatchObject({
      allowed: true,
    });
    expect(can(stu, "directory:read", { campusId: CAMPUS_G, fields: ["rollNo"] })).toMatchObject({
      allowed: false,
      layer: 7,
      reason: "field_forbidden",
    });

    // The President runs the campus manager account, so sees what campus staff see.
    const pres = makeCampusAdmin("president", CAMPUS_G);
    expect(can(pres, "students:read", { campusId: CAMPUS_G, fields: ["phone"] })).toMatchObject({
      allowed: true,
      audience: "campus_admin_staff",
    });
  });

  it("Layer 8: enforces administrative exceptions (SA-only, no self-verification, no self-grant mutation)", () => {
    const caG = makeCampusAdmin("campus_manager", CAMPUS_G);
    // SGPA is entered by the campus manager; HQ is view-only for it.
    expect(can(caG, "academics:mutate", { campusId: CAMPUS_G })).toMatchObject({ allowed: true });
    expect(can(makeSuperAdmin(), "academics:mutate")).toMatchObject({ allowed: false });
    expect(can(caG, "admin_team:manage", { campusId: CAMPUS_G })).toMatchObject({
      allowed: false,
      layer: 8,
      reason: "super_admin_only",
    });
    expect(can(caG, "tenancy:manage")).toMatchObject({
      allowed: false,
      layer: 8,
      reason: "super_admin_only",
    });
    expect(can(caG, "settings:configure")).toMatchObject({
      allowed: false,
      layer: 8,
      reason: "super_admin_only",
    });

    // President cannot verify their own work item
    const pres = makeCampusAdmin("president", CAMPUS_G, true);
    expect(
      can(pres, "work_items:verify", { campusId: CAMPUS_G, studentId: "stu-pres-1" }),
    ).toMatchObject({
      allowed: false,
      layer: 8,
      reason: "self_verification_forbidden",
    });
    expect(
      can(pres, "work_items:verify", { campusId: CAMPUS_G, studentId: "stu-other" }),
    ).toMatchObject({
      allowed: true,
    });

    // Super Admin cannot alter their own grants
    const sa = makeSuperAdmin();
    expect(can(sa, "admin_team:manage", { targetUserId: sa.userId })).toMatchObject({
      allowed: false,
      layer: 8,
      reason: "self_grant_mutation_forbidden",
    });
  });
});

describe("scopeFor() and DS-1 / DS-3 / DS-5 / DS-6", () => {
  it("DS-1: derives campus scope strictly from the grant and rejects tampered campusId", async () => {
    const caG = makeCampusAdmin("campus_manager", CAMPUS_G);
    const scope = await scopeFor(caG, "students", "read");
    expect(scope).toEqual({
      campusIds: [CAMPUS_G],
      audience: "campus_admin_staff",
    });

    await expect(
      scopeFor(caG, "students", "read", { requestedCampusId: CAMPUS_J }),
    ).rejects.toMatchObject({
      name: "ForbiddenError",
      status: 403,
      reason: "campus_scope_mismatch",
    });

    const presG = makeCampusAdmin("president", CAMPUS_G, true);
    const presScope = await scopeFor(presG, "students", "read");
    expect(presScope.audience).toBe("campus_admin_staff");
    expect(presScope.campusIds).toEqual([CAMPUS_G]);

    // Phase 9: campus admins can obtain imports write scope for their own campus only.
    const importScope = await scopeFor(caG, "imports", "write");
    expect(importScope.campusIds).toEqual([CAMPUS_G]);
    await expect(
      scopeFor(caG, "imports", "write", { requestedCampusId: CAMPUS_J }),
    ).rejects.toMatchObject({
      name: "ForbiddenError",
      status: 403,
      reason: "campus_scope_mismatch",
    });
  });

  it("DS-3: applies directory.crossCampus; leaderboards are always all-campus for students", async () => {
    const stu = makeStudentViewer();

    const dirCross = await scopeFor(stu, "directory", "read", {
      settings: { "directory.crossCampus": true },
    });
    expect(dirCross.campusIds).toBe("all");
    expect(dirCross.audience).toBe("members");

    const dirLocal = await scopeFor(stu, "directory", "read", {
      settings: { "directory.crossCampus": false },
    });
    expect(dirLocal.campusIds).toEqual([CAMPUS_G]);

    for (const module of ["leaderboards", "open_source"] as const) {
      const lb = await scopeFor(stu, module, "read");
      expect(lb.campusIds).toBe("all");
      expect(lb.batchIds).toBeUndefined();
    }
  });

  it("DS-5 & DS-6 & public/error paths", async () => {
    const sa = makeSuperAdmin();
    const saScope = await scopeFor(sa, "students", "read", { requestedCampusId: CAMPUS_J });
    expect(saScope.campusIds).toBe("all");
    expect(saScope.audience).toBe("super_admin");

    const anonPublic = await scopeFor(ANONYMOUS_VIEWER, "campus_public", "read");
    expect(anonPublic.audience).toBe("anonymous");
    expect(anonPublic.campusIds).toBe("all");

    await expect(scopeFor(ANONYMOUS_VIEWER, "directory", "read")).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );

    const incomplete = makeStudentViewer({
      student: { ...makeStudentViewer().student!, profileComplete: false },
    });
    await expect(scopeFor(incomplete, "directory", "read")).rejects.toBeInstanceOf(
      ProfileIncompleteError,
    );

    const editor = makeContentEditor();
    await expect(scopeFor(editor, "students", "read")).rejects.toBeInstanceOf(ForbiddenError);
    const editorPractice = await scopeFor(editor, "practice", "write");
    expect(editorPractice.campusIds).toBe("all");
  });
});

describe("Field registry and project()", () => {
  it("registers every column of every DTO-exposed entity and allows anonymous max only on public campus and public event fields", () => {
    const dtoEntityTables = {
      campus: schema.campus,
      academic_session: schema.academicSession,
      program: schema.program,
      batch: schema.batch,
      section: schema.section,
      batch_session_year: schema.batchSessionYear,
      enrolment: schema.enrolment,
      role_assignment: schema.roleAssignment,
      student: schema.student,
      student_profile: schema.studentProfile,
      external_account: schema.externalAccount,
      notification: schema.notification,
      semester_result: schema.semesterResult,
      work_item: schema.workItem,
      project: schema.project,
      achievement: schema.achievement,
      certificate: schema.certificate,
      hackathon_entry: schema.hackathonEntry,
      oss_evidence: schema.ossEvidence,
      oss_program: schema.ossProgram,
      work_review: schema.workReview,
      platform_sync_state: schema.platformSyncState,
      coding_metrics_current: schema.codingMetricsCurrent,
      coding_metrics_history: schema.codingMetricsHistory,
      manual_stat_submission: schema.manualStatSubmission,
      gh_owner: schema.ghOwner,
      gh_repository: schema.ghRepository,
      gh_pull_request: schema.ghPullRequest,
      oss_metrics_current: schema.ossMetricsCurrent,
      github_activity_current: schema.githubActivityCurrent,
      readiness_score_current: schema.readinessScoreCurrent,
      readiness_snapshot: schema.readinessSnapshot,
      readiness_snapshot_row: schema.readinessSnapshotRow,
      opportunity: schema.opportunity,
      opportunity_target_campus: schema.opportunityTargetCampus,
      opportunity_bookmark: schema.opportunityBookmark,
      club: schema.club,
      club_membership: schema.clubMembership,
      event: schema.event,
      practice_category: schema.practiceCategory,
      practice_topic: schema.practiceTopic,
      practice_content_version: schema.practiceContentVersion,
    } as const;

    // Non-DTO auth/infrastructure/configuration tables explicitly excluded from FIELD_REGISTRY.
    const internalInfraTables = new Set<string>([
      "user",
      "session",
      "account",
      "verification",
      "two_factor",
      "activation_token",
      "allowed_email_domain",
      "system_setting",
      "audit_log",
      "rate_limit_bucket",
      "import_job",
      "import_job_row",
      "export_job", // Owner-only job metadata; snapshots/bytes never enter generic DTOs.
      "worker_heartbeat",
      "handle_conflict",
      "field_visibility_override",
      "adapter_health",
      "codeforces_cursor",
      "provider_request_clock",
      "github_oauth_state",
      "oss_policy_version",
      "scoring_config_version",
      "landing_card",
      // Campus content, not student records: the DAL returns fixed DTOs (blogs are public).
      "blog_post",
      "campus_blog_post",
      "presidents_meeting",
      // Products are shown to every member through fixed DTOs (name, campus, profile link only).
      "product",
      "product_screenshot",
      "product_member",
      "product_vote",
      "product_review",
      "product_report",
    ]);

    const registeredTableSet = new Set<string>(
      Object.values(dtoEntityTables).map((t) => getTableName(t)),
    );
    expect(registeredTableSet.size).toBe(Object.keys(dtoEntityTables).length);

    // Every exported pgTable in @campus-msot/db must be either DTO-registered or explicitly infra.
    for (const value of Object.values(schema)) {
      if (is(value, Table)) {
        const tableName = getTableName(value);
        expect(
          registeredTableSet.has(tableName) || internalInfraTables.has(tableName),
          `Schema table "${tableName}" must be registered in FIELD_REGISTRY or listed as internal infra`,
        ).toBe(true);
      }
    }

    // Every EntityKey in FIELD_REGISTRY must be covered here.
    expect(Object.keys(FIELD_REGISTRY).sort()).toEqual(Object.keys(dtoEntityTables).sort());

    for (const [entity, table] of Object.entries(dtoEntityTables) as Array<
      [keyof typeof dtoEntityTables, (typeof dtoEntityTables)[keyof typeof dtoEntityTables]]
    >) {
      const tableCols = Object.keys(getTableColumns(table)).sort();
      const registeredCols = FIELD_REGISTRY[entity].map((f) => f.key).sort();
      expect(registeredCols, `Column mismatch for entity "${entity}"`).toEqual(tableCols);
    }

    const expectedPublicCampusFields = new Set([
      "id",
      "slug",
      "name",
      "displayLabel",
      "city",
      "state",
      "description",
    ]);
    const expectedPublicEventFields = new Set([
      "slug",
      "title",
      "descriptionMd",
      "posterUrl",
      "registrationUrl",
      "startsAt",
      "endsAt",
      "category",
      "speakerName",
    ]);
    const expectedPublicPracticeCategoryFields = new Set([
      "id",
      "slug",
      "title",
      "displayOrder",
      "parentId",
    ]);
    for (const [entity, defs] of Object.entries(FIELD_REGISTRY)) {
      for (const def of defs) {
        if (def.maxAudience === "anonymous") {
          if (entity === "campus") {
            expect(expectedPublicCampusFields.has(def.key), `${entity}.${def.key}`).toBe(true);
          } else if (entity === "event") {
            expect(expectedPublicEventFields.has(def.key), `${entity}.${def.key}`).toBe(true);
          } else if (entity === "practice_category") {
            expect(expectedPublicPracticeCategoryFields.has(def.key), `${entity}.${def.key}`).toBe(
              true,
            );
          } else {
            throw new Error(`Unexpected anonymous maxAudience on ${entity}.${def.key}`);
          }
        }
      }
    }
  });

  it("projects strictly allowlisted keys per audience and enforces maxAudience clamps", () => {
    const studentRow = {
      id: "stu-1",
      campusId: CAMPUS_G,
      rollNo: "MSOT-G-001",
      fullName: "DEMO Student",
      officialEmail: "demo@students.mirai.test",
      phone: "+919999999999",
      status: "active",
      userId: "user-1",
      activatedAt: new Date("2026-11-01T00:00:00Z"),
      deactivatedAt: null,
      deactivationReason: "secret admin reason",
      createdAt: new Date("2026-11-01T00:00:00Z"),
      updatedAt: new Date("2026-11-01T00:00:00Z"),
      privateNote: "must never leak",
      passwordHash: "must never leak",
    };

    expect(project(studentRow, "student", "anonymous")).toEqual({});

    const membersProj = project(studentRow, "student", "members");
    expect(Object.keys(membersProj).sort()).toEqual(["campusId", "fullName", "id"]);
    expect(membersProj).not.toHaveProperty("rollNo");
    expect(membersProj).not.toHaveProperty("officialEmail");
    expect(membersProj).not.toHaveProperty("phone");
    expect(membersProj).not.toHaveProperty("privateNote");

    const caStudentProj = project(studentRow, "student", "campus_admin_student");
    expect(caStudentProj).toHaveProperty("rollNo");
    expect(caStudentProj).toHaveProperty("officialEmail");
    expect(caStudentProj).not.toHaveProperty("phone");
    expect(caStudentProj).not.toHaveProperty("userId");
    expect(caStudentProj).not.toHaveProperty("deactivationReason");

    const caStaffProj = project(studentRow, "student", "campus_admin_staff");
    expect(caStaffProj).toHaveProperty("phone");
    expect(caStaffProj).toHaveProperty("deactivationReason");
    expect(caStaffProj).not.toHaveProperty("userId");

    const selfProj = project(studentRow, "student", "self");
    expect(selfProj).toHaveProperty("phone");
    expect(selfProj).toHaveProperty("rollNo");
    expect(selfProj).toHaveProperty("officialEmail");
    expect(selfProj).not.toHaveProperty("userId");
    expect(selfProj).not.toHaveProperty("deactivationReason");

    const saProj = project(studentRow, "student", "super_admin");
    expect(saProj).toHaveProperty("userId");
    expect(saProj).toHaveProperty("phone");
    expect(saProj).not.toHaveProperty("privateNote");

    // Attempted widening override cannot breach maxAudience
    const clamped = allowedKeysFor("student", "members", {
      audiences: { "student.rollNo": "members", "student.phone": "anonymous" },
    });

    expect(clamped).not.toContain("rollNo");
    expect(clamped).not.toContain("phone");
  });

  it("keeps practice topics and content versions out of anonymous projections", () => {
    const draftTopic = {
      id: "topic-1",
      slug: "arrays",
      categoryId: "category-1",
      title: "Arrays",
      summary: "A draft topic",
      bodyMd: "Unpublished content",
      difficulty: "easy",
      tags: ["dsa"],
      status: "draft",
      licence: "original",
      sourceNote: "Internal rights review",
      ownerReviewedAt: new Date("2026-12-07T10:00:00Z"),
      ownerReviewedBy: "owner-1",
      publishedVersionId: "version-1",
    };

    expect(project(draftTopic, "practice_topic", "anonymous")).toEqual({});
    expect(project({ ...draftTopic, status: "published" }, "practice_topic", "anonymous")).toEqual(
      {},
    );
    expect(
      project({ body: { answerKey: "private" } }, "practice_content_version", "anonymous"),
    ).toEqual({});
  });

  it("handles resume opt-in and public campus projection cleanly", () => {
    const profileRow = {
      studentId: "stu-1",
      bio: "Hello",
      skills: ["ts"],
      interests: ["systems"],
      track: "backend",
      githubUrl: "https://github.com/demo",
      linkedinUrl: "https://www.linkedin.com/in/demo",
      resumeUrl: "https://drive.example.com/resume.pdf",
      portfolioUrl: null,
      otherLinks: [],
      shareResumeWithMembers: true,
      profileCompletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    expect(project(profileRow, "student_profile", "members")).not.toHaveProperty("resumeUrl");
    expect(
      project(profileRow, "student_profile", "members", { shareResumeWithMembers: true }),
    ).toHaveProperty("resumeUrl", "https://drive.example.com/resume.pdf");
    expect(
      project(profileRow, "student_profile", "anonymous", { shareResumeWithMembers: true }),
    ).toEqual({});

    const campusRow = {
      id: CAMPUS_G,
      slug: "ghaziabad",
      name: "Ghaziabad",
      displayLabel: "Mirai Ghaziabad",
      city: "Ghaziabad",
      state: "UP",
      description: "Public campus description",
      status: "active",
      settings: { internalFlag: true },
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const publicCampus = project(campusRow, "campus", "anonymous");
    expect(Object.keys(publicCampus).sort()).toEqual([
      "city",
      "description",
      "displayLabel",
      "id",
      "name",
      "slug",
      "state",
    ]);
    expect(publicCampus).not.toHaveProperty("settings");
    expect(publicCampus).not.toHaveProperty("status");
  });

  it("computes effective audience as min(HQ setting, registry max) with student opt-ins and HQ narrowing precedence", () => {
    const profileRow = {
      studentId: "stu-1",
      bio: "Hello",
      skills: ["ts"],
      resumeUrl: "https://drive.example.com/resume.pdf",
    };

    // HQ narrows bio to campus_admin_student -> members no longer see bio; campus admins still do.
    const narrowedBio = { hqAudiences: { "student_profile.bio": "campus_admin_student" as const } };
    expect(project(profileRow, "student_profile", "members", narrowedBio)).not.toHaveProperty(
      "bio",
    );
    expect(
      project(profileRow, "student_profile", "campus_admin_student", narrowedBio),
    ).toHaveProperty("bio", "Hello");

    // Student opt-in reveals resumeUrl when HQ keeps default, but HQ narrowing overrides opt-in.
    expect(
      project(profileRow, "student_profile", "members", {
        hqAudiences: {},
        shareResumeWithMembers: true,
      }),
    ).toHaveProperty("resumeUrl");
    expect(
      project(profileRow, "student_profile", "members", {
        hqAudiences: { "student_profile.resumeUrl": "campus_admin_staff" },
        shareResumeWithMembers: true,
      }),
    ).not.toHaveProperty("resumeUrl");

    // Attempted HQ widening in overrides is clamped to registry maxAudience.
    expect(
      project({ rollNo: "R-1", fullName: "Student" }, "student", "members", {
        hqAudiences: { "student.rollNo": "members", "student.fullName": "anonymous" },
      }),
    ).toEqual({ fullName: "Student" });
  });
});

describe("resolveViewerFromSession() and computeProfileComplete()", () => {
  it("computes PROF-01 completeness and treats missing Phase 10 fields as incomplete", () => {
    expect(
      computeProfileComplete({
        fullName: "DEMO Student",
        officialEmail: "demo@students.mirai.test",
        campusId: CAMPUS_G,
        rollNo: "001",
        batchId: BATCH_G1,
        status: "active",
        githubUrl: null,
        linkedinUrl: null,
        resumeUrl: null,
        leetcodeHandle: null,
      }),
    ).toBe(false);

    expect(
      computeProfileComplete({
        fullName: "DEMO Student",
        officialEmail: "demo@students.mirai.test",
        campusId: CAMPUS_G,
        rollNo: "001",
        batchId: BATCH_G1,
        status: "active",
        githubUrl: "https://github.com/demo",
        linkedinUrl: "https://www.linkedin.com/in/demo",
        resumeUrl: "https://drive.example.com/r",
        leetcodeHandle: "demo_lc",
        profileCompletedAt: new Date("2026-11-27T10:00:00Z"),
      }),
    ).toBe(true);

    // All required fields but onboarding never finished: still gated (Phase 10, plan.md §6.3).
    expect(
      computeProfileComplete({
        fullName: "DEMO Student",
        officialEmail: "demo@students.mirai.test",
        campusId: CAMPUS_G,
        rollNo: "001",
        batchId: BATCH_G1,
        status: "active",
        githubUrl: "https://github.com/demo",
        linkedinUrl: "https://www.linkedin.com/in/demo",
        resumeUrl: "https://drive.example.com/r",
        leetcodeHandle: "demo_lc",
        profileCompletedAt: null,
      }),
    ).toBe(false);
  });

  it("revokes expired admin sessions, throws MfaRequiredError for un-enrolled SA, and touches activity", async () => {
    const now = new Date("2026-11-27T12:00:00Z");
    const activeSession = {
      session: {
        id: "sess-1",
        userId: "u-1",
        token: "tok",
        expiresAt: new Date("2026-12-04T00:00:00Z"),
        createdAt: new Date("2026-11-27T09:00:00Z"),
        updatedAt: new Date("2026-11-27T09:00:00Z"),
        lastActiveAt: new Date("2026-11-27T09:30:00Z"), // 2.5h idle -> expired for admin
        reauthAt: null,
        ipAddress: null,
        userAgent: null,
      },
      user: {
        id: "u-1",
        email: "sa@staff.mirai.test",
        name: "SA",
        emailVerified: true,
        image: null,
        status: "active",
        twoFactorEnabled: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    } as unknown as ActiveSession;

    const saGrant: ActiveGrant = {
      id: "g-1",
      role: "super_admin",
      campusId: null,
      title: null,
      revokedAt: null,
    };

    const revokeSession = vi.fn(() => Promise.resolve(true));
    const touchSessionActivity = vi.fn(() => Promise.resolve(true));

    const expiredViewer = await resolveViewerFromSession(
      activeSession,
      {
        getActiveGrants: () => Promise.resolve([saGrant]),
        revokeSession,
        touchSessionActivity,
        loadStudent: () => Promise.resolve(undefined),
      },
      now,
    );
    expect(expiredViewer).toEqual(ANONYMOUS_VIEWER);
    expect(revokeSession).toHaveBeenCalledWith("sess-1");
    expect(touchSessionActivity).not.toHaveBeenCalled();

    // Fresh time, but SA without TOTP -> throws MfaRequiredError
    const freshNow = new Date("2026-11-27T10:00:00Z");
    await expect(
      resolveViewerFromSession(
        activeSession,
        {
          getActiveGrants: () => Promise.resolve([saGrant]),
          revokeSession,
          touchSessionActivity,
          loadStudent: () => Promise.resolve(undefined),
        },
        freshNow,
      ),
    ).rejects.toBeInstanceOf(MfaRequiredError);

    // Enrolled SA -> touches session activity and returns AuthenticatedViewer
    const enrolledSession = {
      ...activeSession,
      user: { ...activeSession.user, twoFactorEnabled: true },
    } as unknown as ActiveSession;
    const okViewer = await resolveViewerFromSession(
      enrolledSession,
      {
        getActiveGrants: () => Promise.resolve([saGrant]),
        revokeSession,
        touchSessionActivity,
        loadStudent: () => Promise.resolve(undefined),
      },
      freshNow,
    );
    expect(touchSessionActivity).toHaveBeenCalledTimes(1);
    expect(okViewer.authenticated).toBe(true);

    // Phase 7: security.requireMfaForCampusAdmins holds an un-enrolled campus admin at /mfa/setup.
    const caGrant: ActiveGrant = {
      id: "g-2",
      role: "campus_admin",
      campusId: CAMPUS_G,
      title: "campus_manager",
      revokedAt: null,
    };
    const caDeps = (required: boolean) => ({
      getActiveGrants: () => Promise.resolve([caGrant]),
      revokeSession,
      touchSessionActivity,
      loadStudent: () => Promise.resolve(undefined),
      campusAdminMfaRequired: vi.fn(() => Promise.resolve(required)),
    });
    await expect(
      resolveViewerFromSession(activeSession, caDeps(true), freshNow),
    ).rejects.toBeInstanceOf(MfaRequiredError);
    expect(
      (await resolveViewerFromSession(activeSession, caDeps(false), freshNow)).authenticated,
    ).toBe(true);
    // Enrolled campus admins never trigger the settings read.
    const enrolledDeps = caDeps(true);
    expect(
      (await resolveViewerFromSession(enrolledSession, enrolledDeps, freshNow)).authenticated,
    ).toBe(true);
    expect(enrolledDeps.campusAdminMfaRequired).not.toHaveBeenCalled();
  });
});
