/**
 * Generated Authorization Matrix runner (`pnpm test:authz`, Prompt 5.5, plan.md §10.3).
 * 1. Auto-imports every Server Action & API Route Handler in `apps/web/src` so `ACTION_REGISTRY`
 *    is completely populated.
 * 2. Fails if any registered action or manifest route lacks a matrix row.
 * 3. Executes every matrix row against all 9 integration DB fixtures and asserts no `forbiddenKeys`.
 * 4. Exercises `tamper()` helpers against DS-1 campus isolation, cohort scope, and field projectors.
 */
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { eq, sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { getAcademicRecord } from "@campus-msot/core/academics";
import { writeAudit } from "@campus-msot/core/audit";
import {
  ACTION_REGISTRY,
  ForbiddenError,
  NotFoundError,
  ProfileIncompleteError,
  ROUTE_MANIFEST,
  UnauthenticatedError,
  ValidationError,
  action,
  allowedKeysFor,
  can,
  getRegisteredActions,
  getRouteManifestKeys,
  getViewer,
  project,
  routeHandler,
  scopeFor,
  type Audience,
  type AuthenticatedViewer,
  type RouteManifestEntry,
  type Viewer,
} from "@campus-msot/core/authz";
import {
  AUTHZ_FIXTURE_IDS,
  assertNoForbiddenKeys,
  schema,
  seedAuthzFixtures,
  tamper,
  withAuthzRollback,
} from "@campus-msot/core/authz/testing";
import {
  getCampusOverview,
  getHqComparison,
  getHqSnapshotTrends,
  getReport,
  listFollowup,
  listCampusTeam,
  listAuditFeed,
  getPublicCampusBySlug,
  getStudentById,
  listDirectory,
  listStudents,
} from "@campus-msot/core/dal";
import { getPublicEventBySlug, listPublicEvents } from "@campus-msot/core/events";
import { AUDIT_LIST, FOLLOWUP_LIST, REPORT_KEYS, REPORT_LIST } from "@campus-msot/core/list";
import { setSetting } from "@campus-msot/core/settings";
import { createWorkDraftAction, submitWorkAction, reviewWorkAction } from "@campus-msot/core/work";

import { ACTION_PROBES } from "./action-probes";
import { ACADEMIC_FORBIDDEN_KEYS } from "./authz.matrix";
import {
  AUTHZ_MATRIX,
  assertMatrixCoverage,
  INCOMPLETE_STUDENT_EXPECTATIONS,
  type AuthzMatrixRow,
  type MatrixOutcome,
} from "./authz.matrix";
import { probeDeps, type Probe, type Tx } from "./hq-probes";
import { IMPORT_PROBE_DOMAIN, insertProbeImportJob, prepareImportWorld } from "./import-probes";

import type { Transaction, AuthzFixtureId, AuthzFixtureSet } from "@campus-msot/core/authz/testing";

import { GET as getHealth } from "@/app/api/health/route";
import { requestActivationAction, verifyActivationAction } from "@/lib/activation-actions";
import {
  handleGetExportDownload,
  handleGetExportNotices,
  handleGetExportOptions,
  handleGetExportStatus,
  handlePostExportPdf,
} from "@/lib/api-export-pdf";
import { handleGetExportCsv } from "@/lib/api-exports";
import { handleGetImportReport } from "@/lib/api-import-report";
import { handleGetMe } from "@/lib/api-me";
import { handlePostOwnExport } from "@/lib/api-own-export";
import { handleReadiness as getReady } from "@/lib/api-ready";
import { handleGithubCallback } from "@/lib/github-callback";
import {
  correctStudentHandleAction,
  linkOwnHandleAction,
  resolveHandleConflictAction,
} from "@/lib/handle-actions";
import {
  assignStudentAdminAction,
  changeAdminTitleAction,
  inviteStaffAdminAction,
  revokeAdminGrantAction,
} from "@/lib/hq-admin-actions";
import {
  archiveCampusAction,
  createCampusAction,
  updateCampusAction,
} from "@/lib/hq-campus-actions";
import {
  addEmailDomainAction,
  updateAccessSettingsAction,
  updatePrivacySettingsAction,
  updateSecuritySettingsAction,
} from "@/lib/hq-settings-actions";
import {
  confirmStudentImportAction,
  sendStudentImportActivationsAction,
  uploadStudentImportAction,
} from "@/lib/import-actions";
import { loadImportJobPage } from "@/lib/imports-page";
import { loadJobsPage } from "@/lib/jobs-page";
import { decideMemberGate, ONBOARDING_PATH } from "@/lib/member-gate";
import { loadMemberHome } from "@/lib/member-home";
import { operationalScope } from "@/lib/operational-pages";
import { revokeAllSessionsAction, revokeOwnSessionAction } from "@/lib/settings-actions";
import {
  createStudentAction,
  deactivateStudentAction,
  reactivateStudentAction,
  resendStudentActivationAction,
  transferStudentAction,
  updateStudentAction,
} from "@/lib/student-actions";
import {
  loadAdminStudentDetailPage,
  loadAdminStudentsPage,
  loadHqStudentDetailPage,
  loadHqStudentsPage,
} from "@/lib/students-list";
import { loadOwnWork, loadOwnWorkItem } from "@/lib/work-page";
import "@/lib/auth-actions";
import "@/lib/club-actions";
import "@/lib/event-actions";
import "@/lib/landing-actions";
import "@/app/api/v1/me/route";
import { proxy } from "@/proxy";

function findWebHandlerFiles(dir: string, suffix: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findWebHandlerFiles(full, suffix));
    } else if (entry.name.endsWith(suffix)) {
      results.push(full);
    }
  }
  return results.sort();
}

beforeAll(async () => {
  const webSrcRoot = resolve(import.meta.dirname, "../../src");
  const apiRoutes = findWebHandlerFiles(join(webSrcRoot, "app/api"), "route.ts");
  const actionFiles = findWebHandlerFiles(join(webSrcRoot, "lib"), "actions.ts");
  for (const file of [...apiRoutes, ...actionFiles]) {
    await import(pathToFileURL(file).href);
  }
});

function buildRequest(
  baseURL: string,
  path: string,
  options: { readonly cookie?: string | null; readonly method?: string } = {},
): NextRequest {
  const headers = new Headers();
  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }
  return new NextRequest(new URL(path, baseURL), {
    method: options.method ?? "GET",
    headers,
  });
}

function evaluateZoneAccess(
  viewer: Viewer,
  zone: "app" | "admin" | "hq",
  pathname: string,
): MatrixOutcome {
  if (!viewer.authenticated) return "redirect_login";

  if (zone === "app") {
    // The real member gate used by the /app layout (Phase 10.3).
    const gate = decideMemberGate(viewer, pathname);
    if (gate.kind === "redirect") {
      return gate.to === ONBOARDING_PATH ? "redirect_onboarding" : "redirect_member_home";
    }
    return gate.kind;
  }

  if (zone === "admin") {
    const caGrant = viewer.grants.find((g) => g.role === "campus_admin");
    if (!caGrant) return "deny";
    return can(viewer, "students:read", { campusId: caGrant.campusId }).allowed ? "allow" : "deny";
  }

  return can(viewer, "tenancy:manage").allowed ? "allow" : "deny";
}

/**
 * Run a real Server Action probe as `viewer` in a savepoint (so a denied or failed call never
 * poisons the shared transaction). Authorization errors → "deny"; any other error fails the test.
 */
async function runActionProbe(
  tx: Tx,
  fixtureSet: AuthzFixtureSet,
  viewer: Viewer,
  probe: Probe,
  label: string,
): Promise<MatrixOutcome> {
  try {
    await tx.transaction(async (sp) => {
      await probe({ tx: sp, fixtures: fixtureSet, viewer });
    });
    return "allow";
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof UnauthenticatedError) return "deny";
    if (error instanceof NotFoundError) return "404";
    throw new Error(`${label}: probe failed with a non-authorization error`, { cause: error });
  }
}

/** Modules whose actions are still scored by the Phase 4 `can()` approximation below. */
const PHASE4_APPROXIMATED_MODULES = new Set(["auth", "activation"]);

function evaluatePhase4AuthActionOutcome(key: string, viewer: Viewer): MatrixOutcome {
  if (
    key === "auth.login" ||
    key === "auth.activation_request" ||
    key === "auth.activation_verify" ||
    key === "auth.forgot_password" ||
    key === "auth.reset_password" ||
    key === "auth.set_password" ||
    key === "auth.mfa_verify_login"
  ) {
    return can(viewer, "public:read").allowed ? "allow" : "deny";
  }

  if (!viewer.authenticated) return "deny";
  return can(viewer, "auth:session_read", { studentId: viewer.student?.id }).allowed
    ? "allow"
    : "deny";
}

async function assertRouteExecution(
  tx: Parameters<Parameters<typeof withAuthzRollback>[0]>[0],
  fixtureSet: AuthzFixtureSet,
  row: AuthzMatrixRow,
  manifestEntry: RouteManifestEntry,
  fixtureId: AuthzFixtureId,
): Promise<void> {
  const entry = fixtureSet.fixtures[fixtureId];
  const expected = row.outcomes[fixtureId];

  const req = buildRequest(fixtureSet.baseURL, manifestEntry.samplePath, { cookie: entry.cookie });
  const proxyResponse = proxy(req);

  if (manifestEntry.zone === "practice_reserved") {
    expect(expected).toBe("redirect_practice");
    expect(proxyResponse.status, `${row.key} (${fixtureId})`).toBe(307);
    expect(new URL(proxyResponse.headers.get("location") ?? "", fixtureSet.baseURL).pathname).toBe(
      "/practice",
    );
    return;
  }

  if (
    manifestEntry.zone === "app" ||
    manifestEntry.zone === "admin" ||
    manifestEntry.zone === "hq"
  ) {
    expect(proxyResponse.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(proxyResponse.headers.get("cache-control")).toBe("private, no-store");

    if (fixtureId === "anon") {
      expect(expected).toBe("redirect_login");
      expect(proxyResponse.status).toBe(307);
      const location = proxyResponse.headers.get("location") ?? "";
      expect(location).toContain("/login?next=");
    } else {
      expect(proxyResponse.headers.get("x-middleware-next")).toBe("1");
    }

    const actualOutcome = evaluateZoneAccess(
      entry.viewer,
      manifestEntry.zone,
      manifestEntry.samplePath,
    );
    expect(actualOutcome, `${row.key} (${fixtureId})`).toBe(expected);
    if (row.key === "route.hq.jobs") {
      const result = await loadJobsPage(entry.viewer, tx);
      expect(result.status).toBe(expected === "allow" ? "ok" : "denied");
      expect(result).not.toHaveProperty("data");
      if (result.status === "ok") {
        expect(result.dashboard.runs.every((run) => !("data" in run) && !("output" in run))).toBe(
          true,
        );
      }
    }
    return;
  }

  if (manifestEntry.zone === "public" || manifestEntry.zone === "auth_public") {
    expect(proxyResponse.headers.get("x-middleware-next")).toBe("1");
    expect(proxyResponse.headers.get("content-security-policy")).toBeTruthy();

    if (row.key === "route.public.campus") {
      const scope = await scopeFor(entry.viewer, "campus_public", "read", { db: tx });
      const activeCampus = await getPublicCampusBySlug(scope, fixtureSet.campuses.G.slug, tx);
      expect(activeCampus).toBeTruthy();
      assertNoForbiddenKeys(
        activeCampus,
        row.forbiddenKeys?.[entry.audience],
        `${row.key} (${fixtureId})`,
      );

      const inactiveCampus = await getPublicCampusBySlug(
        scope,
        fixtureSet.campuses.inactive.slug,
        tx,
      );
      expect(inactiveCampus).toBeNull();
    }
    if (row.key === "route.public.events" || row.key === "route.public.event_detail") {
      const scope = await scopeFor(entry.viewer, "public", "read", { db: tx });
      const events = await listPublicEvents(scope, {}, tx);
      for (const ev of events) {
        assertNoForbiddenKeys(ev, row.forbiddenKeys?.[entry.audience], `${row.key} (${fixtureId})`);
      }
      if (row.key === "route.public.event_detail") {
        const missing = await getPublicEventBySlug(scope, "nonexistent-members-only-event", tx);
        expect(missing).toBeNull();
      }
    }
    expect(expected).toBe("allow");
    return;
  }

  // API routes
  expect(proxyResponse.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  expect(proxyResponse.headers.get("cache-control")).toBe("private, no-store");

  if (row.key === "route.api.ready") {
    const res = await getReady(req, () => tx.execute(sql`SELECT 1`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ready" });
    return;
  }
  if (row.key === "route.api.health") {
    const res = getHealth();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    assertNoForbiddenKeys(body, row.forbiddenKeys?.[entry.audience], `${row.key} (${fixtureId})`);
    return;
  }

  if (row.key === "route.api.auth") {
    const res = await fixtureSet.auth.handler(req);
    expect(res.status).toBe(200);
    const sessionBody = (await res.json()) as unknown;
    assertNoForbiddenKeys(
      sessionBody,
      row.forbiddenKeys?.[entry.audience],
      `${row.key} (${fixtureId})`,
    );
    return;
  }

  if (row.key === "api.github.callback") {
    const response = await handleGithubCallback(req, {
      db: tx,
      getViewer: () => Promise.resolve(entry.viewer),
      withTransaction: (fn) => tx.transaction(fn),
    });
    expect(response.status).toBe(expected === "allow" ? 303 : fixtureId === "anon" ? 401 : 403);
    return;
  }

  if (row.key === "api.me.get") {
    const res = await handleGetMe(req, {
      db: tx,
      getViewer: async (r) => getViewer({ auth: fixtureSet.auth, headers: r.headers, db: tx }),
      withTransaction: async (fn) => fn(tx as never),
    });
    if (expected === "deny") {
      expect(res.status, `${row.key} (${fixtureId})`).toBe(401);
      expect(await res.text(), `${row.key} (${fixtureId}) 401 body`).toBe("");
      return;
    }
    expect(res.status, `${row.key} (${fixtureId})`).toBe(200);
    const json = (await res.json()) as unknown;
    assertNoForbiddenKeys(json, row.forbiddenKeys?.[entry.audience], `${row.key} (${fixtureId})`);
    return;
  }

  if (row.key === "api.imports.report") {
    // A real job on campus G inside a savepoint (rolled back after the request).
    await tx.transaction(async (sp) => {
      const job = await insertProbeImportJob(sp, fixtureSet, fixtureSet.campuses.G.id, "applied");
      const reportReq = buildRequest(fixtureSet.baseURL, `/api/v1/imports/${job.id}/report`, {
        cookie: entry.cookie,
      });
      const res = await handleGetImportReport(reportReq, {
        db: sp,
        getViewer: async (r) => getViewer({ auth: fixtureSet.auth, headers: r.headers, db: sp }),
        withTransaction: async (fn) => fn(sp),
      });
      const label = `${row.key} (${fixtureId})`;
      if (expected === "deny") {
        expect(res.status, label).toBe(fixtureId === "anon" ? 401 : 403);
      } else if (expected === "404") {
        expect(res.status, label).toBe(404);
      } else {
        expect(res.status, label).toBe(200);
        expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
        const text = await res.text();
        expect(text.replace(/^\uFEFF/, "").split("\n")[0]).toBe(
          "row_no,roll_no,planned_action,outcome,changes,errors,activation_email",
        );
        const [audit] = await sp
          .select()
          .from(schema.auditLog)
          .where(eq(schema.auditLog.entityId, job.id));
        expect(audit?.action, label).toBe("export.csv");
      }
    });
    return;
  }

  if (
    [
      "api.exports.pdf",
      "api.exports.status",
      "api.exports.download",
      "api.exports.notices",
      "api.exports.options",
      "api.exports.own",
    ].includes(row.key)
  ) {
    const deps = {
      db: tx,
      getViewer: async (r: Request) =>
        getViewer({ auth: fixtureSet.auth, headers: r.headers, db: tx }),
      withTransaction: async <T>(fn: (sp: Transaction) => Promise<T>) => fn(tx as Transaction),
    };
    if (row.key === "api.exports.own") {
      const response = await handlePostOwnExport(
        new Request(req.url, {
          method: "POST",
          headers: {
            cookie: entry.cookie ?? "",
            origin: fixtureSet.baseURL,
            "content-type": "application/json",
          },
          body: JSON.stringify({ format: "json" }),
        }),
        deps,
      );
      expect(response.status, `${row.key} (${fixtureId})`).toBe(
        expected === "allow" ? 200 : fixtureId === "anon" ? 401 : 403,
      );
      if (expected === "allow") {
        const body: unknown = await response.json();
        expect(body).toHaveProperty("profile.id", entry.studentId);
        for (const other of Object.values(fixtureSet.fixtures))
          if (other.studentId && other.studentId !== entry.studentId)
            expect(JSON.stringify(body)).not.toContain(other.studentId);
      }
    } else if (row.key === "api.exports.options") {
      const response = await handleGetExportOptions(req, deps);
      expect(response.status, `${row.key} (${fixtureId})`).toBe(
        expected === "allow" ? 200 : fixtureId === "anon" ? 401 : 403,
      );
    } else if (row.key === "api.exports.pdf") {
      const response = await handlePostExportPdf(
        new Request(req.url, {
          method: "POST",
          headers: {
            cookie: entry.cookie ?? "",
            origin: fixtureSet.baseURL,
            "content-type": "application/json",
          },
          body: JSON.stringify({ columns: ["fullName"] }),
        }),
        deps,
      );
      expect(response.status, `${row.key} (${fixtureId})`).toBe(
        expected === "allow" ? 202 : fixtureId === "anon" ? 401 : 403,
      );
    } else if (row.key === "api.exports.notices") {
      const response = await handleGetExportNotices(req, deps);
      expect(response.status, `${row.key} (${fixtureId})`).toBe(
        expected === "allow" ? 200 : fixtureId === "anon" ? 401 : 403,
      );
    } else {
      const owner = fixtureSet.fixtures.caG.viewer;
      if (!owner.authenticated) throw new Error("Missing export owner.");
      const ownerScope = await scopeFor(owner, "students", "read", { db: tx });
      const [job] = await tx
        .insert(schema.exportJob)
        .values({
          requestedBy: owner.userId,
          listKey: "students",
          filters: {},
          scope: {
            campusIds: ownerScope.campusIds === "all" ? "all" : [...ownerScope.campusIds],
            audience: ownerScope.audience,
          },
          columns: ["fullName"],
          rowCount: 1,
          containsSensitive: false,
          status: "ready",
          file: Buffer.from("%PDF-test"),
          expiresAt: new Date(Date.now() + 86_400_000),
        })
        .returning();
      if (!job) throw new Error("Missing export fixture.");
      const path = row.key === "api.exports.status" ? "status" : "download";
      const handler = path === "status" ? handleGetExportStatus : handleGetExportDownload;
      const response = await handler(
        new Request(`${fixtureSet.baseURL}/api/v1/exports/${path}/${job.id}`, {
          headers: { cookie: entry.cookie ?? "" },
        }),
        deps,
      );
      expect(response.status, `${row.key} (${fixtureId})`).toBe(
        expected === "allow" ? 200 : fixtureId === "anon" ? 401 : 404,
      );
    }
    return;
  }

  if (row.key === "api.exports.csv") {
    const res = await handleGetExportCsv(req, {
      db: tx,
      getViewer: async (r) => getViewer({ auth: fixtureSet.auth, headers: r.headers, db: tx }),
      withTransaction: async (fn) => fn(tx as never),
    });
    if (expected === "deny") {
      const expectedStatus = fixtureId === "anon" ? 401 : 403;
      expect(res.status, `${row.key} (${fixtureId})`).toBe(expectedStatus);
      return;
    }
    expect(res.status, `${row.key} (${fixtureId})`).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    const csvText = await res.text();
    const headerLine = csvText.replace(/^\uFEFF/, "").split("\n")[0] ?? "";
    if (entry.audience === "campus_admin_student") {
      expect(headerLine).not.toContain("phone");
      expect(headerLine).not.toContain("deactivatedAt");
      expect(headerLine).not.toContain("deactivationReason");
    } else {
      expect(headerLine).toContain("phone");
    }
  }
}

describe("Authorization Matrix Harness (Prompt 5.5)", () => {
  it("15.5: academic forbiddenKeys are enforced on live DAL payloads for every audience", () =>
    withAuthzRollback(async (tx) => {
      const world = await seedAuthzFixtures(tx);
      const studentId = world.fixtures.stuG1.studentId!;
      const [session] = await tx
        .insert(schema.academicSession)
        .values({ label: "MATRIX SGPA", startsOn: "2026-01-01", endsOn: "2026-12-31" })
        .returning();
      await tx.insert(schema.semesterResult).values({
        studentId,
        sessionId: session!.id,
        semesterNo: 1,
        sgpa: "8.25",
        updatedBy: world.fixtures.sa.viewer.userId!,
      });
      for (const id of AUTHZ_FIXTURE_IDS) {
        const entry = world.fixtures[id];
        if (["anon", "stuG2", "stuG3", "stuJ1", "caJ"].includes(id)) {
          await expect(
            (async () =>
              getAcademicRecord(
                await scopeFor(entry.viewer, "academics", "read", { db: tx }),
                studentId,
                tx,
              ))(),
          ).rejects.toBeDefined();
          continue;
        }
        const scope = await scopeFor(entry.viewer, "academics", "read", { db: tx });
        const result = await getAcademicRecord(scope, studentId, tx);
        assertNoForbiddenKeys(
          result,
          ACADEMIC_FORBIDDEN_KEYS[scope.audience],
          `academic record (${id})`,
        );
        if (id === "presG" || id === "caG") expect(result).toBeNull();
        else expect(result).toEqual({ semesters: [expect.objectContaining({ sgpa: "8.25" })] });
      }
      for (const id of ["caG", "presG"] as const) {
        const before = await tx.select().from(schema.semesterResult);
        await expect(
          uploadStudentImportAction(
            {
              campusId: world.campuses.G.id,
              fileName: "academic.csv",
              bytes: new TextEncoder().encode(
                `roll_no,semester_no,sgpa\n${world.fixtures.stuG1.viewer.student!.rollNo},1,9\n`,
              ),
            },
            {
              db: tx,
              headers: new Headers(),
              getViewer: () => Promise.resolve(world.fixtures[id].viewer),
            },
          ),
        ).rejects.toMatchObject({ status: 422 });
        expect(await tx.select().from(schema.semesterResult)).toEqual(before);
      }
    }));
  it("operational lists (21.3): real scopes, both CSV endpoints, academic redaction and audited campus tampering", () =>
    withAuthzRollback(async (tx) => {
      const world = await seedAuthzFixtures(tx);
      const academic = await writeAudit(
        {
          actor: { kind: "user", userId: world.fixtures.sa.userId! },
          action: "academic.update",
          entityType: "academic_cell",
          campusId: world.campuses.G.id,
          after: { value: "DEMO-PRIVATE-ACADEMIC" },
        },
        tx,
      );
      for (const actor of ["caG", "presG", "caJ", "sa"] as const) {
        const scope = await scopeFor(world.fixtures[actor].viewer, "audit", "read", { db: tx });
        const audits = await listAuditFeed(scope, AUDIT_LIST.defaults(), tx);
        const followup = await listFollowup(scope, FOLLOWUP_LIST.defaults(), tx);
        const team = await listCampusTeam(scope, undefined, tx);
        expect(team.length).toBeGreaterThan(0);
        if (actor !== "sa") {
          const campusId = actor === "caJ" ? world.campuses.J.id : world.campuses.G.id;
          expect(followup.rows.every((row) => row.campusId === campusId)).toBe(true);
          expect(audits.rows.every((row) => row.campusId === campusId)).toBe(true);
          expect(JSON.stringify(audits)).not.toContain("DEMO-PRIVATE-ACADEMIC");
        } else
          expect(audits.rows.find((row) => row.id === academic.id)?.after).toEqual({
            value: "DEMO-PRIVATE-ACADEMIC",
          });
      }
      await expect(
        operationalScope(
          world.fixtures.caG.viewer,
          "audit",
          "route.admin.activity",
          world.campuses.J.id,
          tx,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
      const denied = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "authz.denied"));
      expect(denied.some((row) => row.campusId === world.campuses.G.id)).toBe(true);
      for (const actor of AUTHZ_FIXTURE_IDS) {
        const fixture = world.fixtures[actor];
        for (const list of ["followup", "audit"] as const) {
          const response = await handleGetExportCsv(
            buildRequest(world.baseURL, `/api/v1/exports/${list}.csv`, { cookie: fixture.cookie }),
            { getViewer: () => Promise.resolve(fixture.viewer), db: tx },
          );
          expect(response.status).toBe(
            actor === "anon" ? 401 : ["caG", "presG", "caJ", "sa"].includes(actor) ? 200 : 403,
          );
          const body = await response.text();
          if (actor !== "sa") expect(body).not.toContain("DEMO-PRIVATE-ACADEMIC");
        }
        if (!["caG", "presG", "caJ", "sa"].includes(actor)) {
          const scope = await scopeFor(fixture.viewer, "public", "read", { db: tx });
          await expect(listCampusTeam(scope, undefined, tx)).rejects.toBeInstanceOf(ForbiddenError);
          await expect(listFollowup(scope, FOLLOWUP_LIST.defaults(), tx)).rejects.toBeInstanceOf(
            ForbiddenError,
          );
          await expect(listAuditFeed(scope, AUDIT_LIST.defaults(), tx)).rejects.toBeInstanceOf(
            ForbiddenError,
          );
        }
      }
    }));

  it("reports (22.3): all nine real CSV endpoints, campus isolation, member denials and audited tampering", () =>
    withAuthzRollback(async (tx) => {
      const world = await seedAuthzFixtures(tx);
      for (const actor of AUTHZ_FIXTURE_IDS) {
        const fixture = world.fixtures[actor];
        for (const key of REPORT_KEYS) {
          const response = await handleGetExportCsv(
            buildRequest(world.baseURL, `/api/v1/exports/reports.${key}.csv`, {
              cookie: fixture.cookie,
            }),
            { getViewer: () => Promise.resolve(fixture.viewer), db: tx },
          );
          const admin = ["caG", "presG", "caJ", "sa"].includes(actor);
          expect(response.status, `${actor}/${key}`).toBe(
            actor === "anon" ? 401 : admin ? 200 : 403,
          );
          if (admin) {
            const scope = await scopeFor(fixture.viewer, "reports", "read", { db: tx });
            const data = await getReport(
              scope,
              key,
              { ...REPORT_LIST.defaults(), pageSize: 100 },
              tx,
            );
            if (actor !== "sa")
              expect(
                data.rows.every(
                  (row) =>
                    row.campusId === (actor === "caJ" ? world.campuses.J.id : world.campuses.G.id),
                ),
              ).toBe(true);
          }
          const csv = await response.text();
          if (actor === "presG") {
            expect(csv).not.toContain("active_backlogs");
            expect(csv).not.toContain("low_attendance");
          }
        }
      }
      const denied = await handleGetExportCsv(
        buildRequest(
          world.baseURL,
          `/api/v1/exports/reports.action-required.csv?campusId=${world.campuses.J.id}`,
          { cookie: world.fixtures.caG.cookie },
        ),
        { getViewer: () => Promise.resolve(world.fixtures.caG.viewer), db: tx },
      );
      expect(denied.status).toBe(403);
      expect(
        (
          await tx.select().from(schema.auditLog).where(eq(schema.auditLog.action, "authz.denied"))
        ).some((row) => row.campusId === world.campuses.G.id),
      ).toBe(true);
    }));

  it("HQ comparison (22.2): aggregate-only HQ payloads and direct DAL denials for every other role", () =>
    withAuthzRollback(async (tx) => {
      const world = await seedAuthzFixtures(tx);
      for (const actor of AUTHZ_FIXTURE_IDS) {
        const scope = await scopeFor(
          world.fixtures[actor].viewer,
          actor === "anon" ? "public" : actor.startsWith("stu") ? "directory" : "students",
          "read",
          { db: tx },
        );
        if (actor !== "sa") {
          await expect(getHqComparison(scope, {}, tx)).rejects.toBeInstanceOf(ForbiddenError);
          await expect(getHqSnapshotTrends(scope, {}, tx)).rejects.toBeInstanceOf(ForbiddenError);
        } else {
          const rows = await getHqComparison(scope, { campusId: world.campuses.G.id }, tx);
          expect(rows).toHaveLength(1);
          expect(scope.campusIds).toBe("all");
          assertNoForbiddenKeys(
            rows,
            [
              "studentId",
              "fullName",
              "rollNo",
              "officialEmail",
              "phone",
              "privateNote",
              "attendancePct",
            ],
            "HQ comparison",
          );
        }
      }
    }));

  it("campus overview (21.2): real admin scopes stay local, HQ selects one campus, and member scopes are denied", () =>
    withAuthzRollback(async (tx) => {
      const world = await seedAuthzFixtures(tx);
      for (const actor of ["caG", "presG", "caJ"] as const) {
        const scope = await scopeFor(world.fixtures[actor].viewer, "students", "read", { db: tx });
        const campusId = actor === "caJ" ? world.campuses.J.id : world.campuses.G.id;
        const remoteId = actor === "caJ" ? world.campuses.G.id : world.campuses.J.id;
        const data = await getCampusOverview(scope, campusId, tx);
        expect(data.campusId).toBe(campusId);
        expect(data.students.total).toBe(actor === "caJ" ? 1 : 4);
        assertNoForbiddenKeys(
          data,
          [
            "before",
            "after",
            "privateNote",
            "cgpa",
            "attendancePct",
            "activeBacklogs",
            "officialEmail",
            "phone",
          ],
          `overview ${actor}`,
        );
        await expect(getCampusOverview(scope, remoteId, tx)).rejects.toBeInstanceOf(ForbiddenError);
      }
      const hq = await scopeFor(world.fixtures.sa.viewer, "students", "read", { db: tx });
      expect((await getCampusOverview(hq, world.campuses.G.id, tx)).students.total).toBe(4);
      expect((await getCampusOverview(hq, world.campuses.J.id, tx)).students.total).toBe(1);
      expect(hq.campusIds).toBe("all");
      await expect(getCampusOverview(hq, undefined, tx)).rejects.toBeInstanceOf(ForbiddenError);
      for (const actor of ["stuG1", "stuG2", "stuG3", "stuJ1"] as const) {
        const scope = await scopeFor(world.fixtures[actor].viewer, "directory", "read", { db: tx });
        await expect(getCampusOverview(scope, world.campuses.G.id, tx)).rejects.toBeInstanceOf(
          ForbiddenError,
        );
      }
      const publicScope = await scopeFor(world.fixtures.anon.viewer, "public", "read", { db: tx });
      await expect(getCampusOverview(publicScope, world.campuses.G.id, tx)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }));

  it("My Work loaders hide peer submissions and private review fields from every student", () =>
    withAuthzRollback(async (tx) => {
      const { fixtures } = await seedAuthzFixtures(tx);
      const owner = fixtures.stuG1.viewer;
      if (!owner.authenticated) throw new Error("Expected owner");
      const item = await createWorkDraftAction(
        {
          kind: "oss_evidence",
          title: "DEMO private contribution",
          details: { forge: "github", prUrl: "https://github.com/demo/repo/pull/1" },
        },
        { db: tx, getViewer: () => Promise.resolve(owner) },
      );
      expect((await loadOwnWork(owner, tx)).map((row) => row.id)).toEqual([item.id]);
      expect((await loadOwnWorkItem(owner, item.id, tx)).item.id).toBe(item.id);
      for (const actor of [fixtures.stuG2, fixtures.stuJ1, fixtures.presG]) {
        if (!actor.viewer.authenticated) throw new Error("Expected student");
        expect(await loadOwnWork(actor.viewer, tx)).toEqual([]);
        await expect(loadOwnWorkItem(actor.viewer, item.id, tx)).rejects.toBeInstanceOf(
          NotFoundError,
        );
      }
      await expect(loadOwnWorkItem(owner, "not-a-uuid", tx)).rejects.toBeInstanceOf(NotFoundError);
      const submitted = await submitWorkAction(
        { id: item.id, version: item.version },
        { db: tx, getViewer: () => Promise.resolve(owner) },
      );
      await reviewWorkAction(
        {
          id: item.id,
          version: submitted.version,
          decision: "rejected",
          studentReason: "DEMO visible reason",
          privateNote: "DEMO PRIVATE MATRIX",
        },
        { db: tx, getViewer: () => Promise.resolve(fixtures.caG.viewer) },
      );
      const projection = await loadOwnWorkItem(owner, item.id, tx);
      const privacyRow = AUTHZ_MATRIX.find((row) => row.key === "work.review");
      assertNoForbiddenKeys(
        projection,
        privacyRow?.forbiddenKeys?.self,
        "PRIV-04 actual student review projection",
      );
      expect(projection.reviews[0]?.reason).toBe("DEMO visible reason");
      expect(JSON.stringify(projection)).not.toContain("DEMO PRIVATE MATRIX");
    }));
  it("requires a matrix row for every registered action and every route manifest entry", () => {
    const actionKeys = getRegisteredActions().map((entry) => entry.key);
    const routeKeys = getRouteManifestKeys();

    expect(actionKeys.length).toBeGreaterThanOrEqual(10);
    expect(ACTION_REGISTRY.has("api.me.get")).toBe(true);
    expect(ACTION_REGISTRY.has("auth.login")).toBe(true);
    expect(routeKeys.length).toBeGreaterThanOrEqual(20);

    assertMatrixCoverage({
      registeredActionKeys: actionKeys,
      routeKeys,
      matrix: AUTHZ_MATRIX,
    });

    const covered = new Set(AUTHZ_MATRIX.map((row) => row.key));
    const entries = getRegisteredActions().filter((entry) => !entry.key.startsWith("test."));
    writeFileSync(
      "/tmp/p24-authz-coverage.json",
      JSON.stringify(
        {
          actions: entries
            .filter((entry) => entry.kind === "action")
            .map((entry) => ({ key: entry.key, covered: covered.has(entry.key) })),
          handlers: entries
            .filter((entry) => entry.kind === "route")
            .map((entry) => ({ key: entry.key, covered: covered.has(entry.key) })),
          routes: ROUTE_MANIFEST.map((entry) => ({
            key: entry.key,
            pattern: entry.pattern,
            covered: covered.has(entry.key),
          })),
          matrixRows: AUTHZ_MATRIX.length,
          missing: [...actionKeys, ...routeKeys].filter((key) => !covered.has(key)),
        },
        null,
        2,
      ),
    );

    // Negative checks on the coverage gate itself: missing action / missing route / duplicate row
    expect(() =>
      assertMatrixCoverage({
        registeredActionKeys: [...actionKeys, "test.unmapped.action"],
        routeKeys,
        matrix: AUTHZ_MATRIX,
      }),
    ).toThrow(/test\.unmapped\.action/);
    expect(() =>
      assertMatrixCoverage({
        registeredActionKeys: actionKeys,
        routeKeys: [...routeKeys, "route.unmapped.page"],
        matrix: AUTHZ_MATRIX,
      }),
    ).toThrow(/route\.unmapped\.page/);
    expect(() =>
      assertMatrixCoverage({
        registeredActionKeys: actionKeys,
        routeKeys,
        matrix: [...AUTHZ_MATRIX, AUTHZ_MATRIX[0]!],
      }),
    ).toThrow(/Duplicate authz\.matrix\.ts rows/);
  });

  it("seeds canonical 9-actor integration fixtures and executes every route matrix row", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { stuG1, stuG2, stuG3, stuJ1, caG, presG, caJ, sa, anon } = fixtureSet.fixtures;

      // Validate DB fixture topology required by Prompt 5.5
      expect(anon.viewer.authenticated).toBe(false);
      expect(stuG1.batchId).toBe(stuG2.batchId);
      expect(stuG1.batchId).not.toBe(stuG3.batchId);
      expect(stuG1.campusId).toBe(stuG3.campusId);
      expect(stuG1.campusId).not.toBe(stuJ1.campusId);
      expect(caG.audience).toBe("campus_admin_staff");
      expect(caG.studentId).toBeNull();
      expect(presG.audience).toBe("campus_admin_student");
      expect(presG.studentId).not.toBeNull();
      expect(caJ.campusId).toBe(fixtureSet.campuses.J.id);
      expect(sa.viewer.authenticated).toBe(true);
      if (sa.viewer.authenticated) {
        expect(sa.viewer.twoFactorEnabled).toBe(true);
        expect(sa.viewer.grants.some((g) => g.role === "super_admin")).toBe(true);
      }

      const routeMap = new Map(ROUTE_MANIFEST.map((entry) => [entry.key, entry]));
      const rowMap = new Map(AUTHZ_MATRIX.map((row) => [row.key, row]));

      for (const manifestEntry of ROUTE_MANIFEST) {
        const row = rowMap.get(manifestEntry.key);
        if (!row) throw new Error(`Missing matrix row for route "${manifestEntry.key}".`);

        for (const fixtureId of AUTHZ_FIXTURE_IDS) {
          await assertRouteExecution(tx, fixtureSet, row, manifestEntry, fixtureId);
        }
      }

      for (const registered of getRegisteredActions()) {
        if (routeMap.has(registered.key)) continue;
        if (registered.key.startsWith("test.")) continue;
        const row = rowMap.get(registered.key);
        if (!row) throw new Error(`Missing matrix row for action "${registered.key}".`);

        const probe = ACTION_PROBES[registered.key];
        if (!probe && !PHASE4_APPROXIMATED_MODULES.has(registered.module)) {
          // Phase 7+: every new action must be executed for real, never approximated.
          throw new Error(`Action "${registered.key}" has no executable probe (hq-probes.ts).`);
        }
        for (const fixtureId of AUTHZ_FIXTURE_IDS) {
          const entry = fixtureSet.fixtures[fixtureId];
          const label = `${registered.key} (${fixtureId})`;
          const actual = probe
            ? await runActionProbe(tx, fixtureSet, entry.viewer, probe, label)
            : evaluatePhase4AuthActionOutcome(registered.key, entry.viewer);
          expect(actual, label).toBe(row.outcomes[fixtureId]);
        }
      }

      // Execute auth.activation_request & auth.activation_verify directly through webAction
      for (const actor of [anon, stuG1]) {
        const res = await requestActivationAction(
          { email: "nonexistent@other.example.test" },
          {
            db: tx,
            getViewer: () => Promise.resolve(actor.viewer),
            withTransaction: (fn) => fn(tx as never),
            headers: new Headers({ "x-forwarded-for": "198.51.100.99" }),
          },
        );
        expect(res).toEqual({ message: "If you're eligible, we've emailed a link" });

        const verifyRes = await verifyActivationAction(
          {
            token: "nonexistent-token",
            rollNo: "DEMO-001",
            newPassword: "valid-password-123",
            confirmPassword: "valid-password-123",
          },
          {
            db: tx,
            getViewer: () => Promise.resolve(actor.viewer),
            withTransaction: (fn) => fn(tx as never),
            headers: new Headers({ "x-forwarded-for": "198.51.100.99" }),
          },
        );
        expect(verifyRes).toEqual({ status: "invalid", reason: "invalid_token" });
      }
    }));

  it("session management is self-only: a foreign session id is 404 and sign-out-everywhere stays within the user", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { stuG1, stuG2, anon } = fixtureSet.fixtures;
      if (!stuG1.viewer.authenticated || !stuG2.viewer.authenticated) {
        throw new Error("expected authenticated student fixtures");
      }
      const deps = (viewer: Viewer) => ({
        db: tx,
        getViewer: () => Promise.resolve(viewer),
        withTransaction: <T>(fn: (t: never) => Promise<T>) => fn(tx as never),
        headers: new Headers(),
      });
      const sessionExists = async (id: string) =>
        (await tx.select().from(schema.session).where(eq(schema.session.id, id))).length === 1;

      const foreignSessionId = stuG2.viewer.session.id;
      // Tamper: stuG1 submits stuG2's session id → 404, and stuG2's session survives.
      await expect(
        // The attacker posts the victim's session id as the form value.
        revokeOwnSessionAction({ sessionId: foreignSessionId }, deps(stuG1.viewer)),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(await sessionExists(foreignSessionId)).toBe(true);

      // Unknown id → the same 404.
      await expect(
        revokeOwnSessionAction(
          { sessionId: "00000000-0000-7000-8000-000000000000" },
          deps(stuG1.viewer),
        ),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Anonymous → 401; server-only fields are rejected by the strict schema.
      await expect(
        revokeOwnSessionAction({ sessionId: foreignSessionId }, deps(anon.viewer)),
      ).rejects.toThrow(/Authentication is required/);
      await expect(
        revokeOwnSessionAction(
          { sessionId: stuG1.viewer.session.id, userId: stuG2.viewer.userId },
          deps(stuG1.viewer),
        ),
      ).rejects.toThrow();

      // Own session revoke works and is audited.
      expect(
        await revokeOwnSessionAction({ sessionId: stuG1.viewer.session.id }, deps(stuG1.viewer)),
      ).toEqual({ revoked: 1, current: true });
      expect(await sessionExists(stuG1.viewer.session.id)).toBe(false);

      // Sign out everywhere for stuG2 removes only stuG2's sessions.
      const others = await tx
        .select({ id: schema.session.id, userId: schema.session.userId })
        .from(schema.session);
      const result = await revokeAllSessionsAction({}, deps(stuG2.viewer));
      expect(result.revoked).toBe(others.filter((s) => s.userId === stuG2.viewer.userId).length);
      const remaining = await tx.select({ userId: schema.session.userId }).from(schema.session);
      expect(remaining.some((s) => s.userId === stuG2.viewer.userId)).toBe(false);
      expect(remaining.length).toBe(others.length - result.revoked);

      const audits = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "auth.sessions_revoked"));
      expect(audits.length).toBe(2);
    }));

  it("HQ structure actions: campus admins tampering with another campus's ids get 403, SA writes are audited", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { caG, presG, caJ, stuG1, sa } = fixtureSet.fixtures;
      const campusJ = fixtureSet.campuses.J;
      const edit = {
        campusId: fixtureSet.campuses.G.id,
        name: "Hijacked",
        slug: fixtureSet.campuses.G.slug,
        displayLabel: null,
        city: null,
        state: null,
        description: null,
        status: "active",
      };

      // caG/presG own campus G; they target campus J by rewriting the id. caJ owns J itself and is
      // still denied: campus structure is HQ-only.
      for (const actor of [caG, presG, caJ, stuG1]) {
        const ctx = { tx, fixtures: fixtureSet, viewer: actor.viewer };
        await expect(
          updateCampusAction(tamper.campusId(edit, campusJ.id), probeDeps(ctx)),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
          archiveCampusAction({ campusId: campusJ.id }, probeDeps(ctx)),
        ).rejects.toBeInstanceOf(ForbiddenError);
      }
      const [unchanged] = await tx
        .select({ name: schema.campus.name, status: schema.campus.status })
        .from(schema.campus)
        .where(eq(schema.campus.id, campusJ.id));
      expect(unchanged).toEqual({ name: campusJ.name, status: "active" });

      // Server-only fields are rejected by the strict schema, even for the Super Admin.
      const saCtx = { tx, fixtures: fixtureSet, viewer: sa.viewer };
      const createInput = {
        name: "DEMO Matrix",
        slug: "matrix-hq-new",
        displayLabel: null,
        city: null,
        state: null,
        description: null,
        status: "active",
      };
      await expect(
        createCampusAction({ ...createInput, settings: { leak: true } }, probeDeps(saCtx)),
      ).rejects.toThrow(/Validation failed/);

      const createdOk = await createCampusAction(createInput, probeDeps(saCtx));
      const audits = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, createdOk.id));
      expect(audits.map((a) => a.action)).toEqual(["campus.create"]);
      expect(audits[0]?.actorUserId).toBe(sa.userId);
      expect(audits[0]?.campusId).toBe(createdOk.id);
    }));

  it("admin management: nobody changes their own grants, campus admins cannot assign, stale sessions must re-authenticate", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { caG, presG, stuG1, sa } = fixtureSet.fixtures;
      if (!sa.viewer.authenticated) throw new Error("expected an authenticated Super Admin");
      const ctxFor = (viewer: Viewer) => ({ tx, fixtures: fixtureSet, viewer });

      // A campus admin (even of the student's own campus) cannot assign: admin team is HQ-only.
      for (const actor of [caG, presG]) {
        await expect(
          assignStudentAdminAction(
            {
              campusId: fixtureSet.campuses.G.id,
              studentId: stuG1.studentId!,
              title: "vice_president",
              note: null,
            },
            probeDeps(ctxFor(actor.viewer)),
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);
      }

      // Self-protection (AC-ROLE-08): the Super Admin holds a campus-admin grant and cannot touch it.
      const [ownGrant] = await tx
        .insert(schema.roleAssignment)
        .values({
          userId: sa.userId!,
          role: "campus_admin",
          campusId: fixtureSet.campuses.G.id,
          title: "other",
        })
        .returning();
      const saCtx = ctxFor(sa.viewer);
      await expect(
        revokeAdminGrantAction({ grantId: ownGrant!.id, reason: "self revoke" }, probeDeps(saCtx)),
      ).rejects.toMatchObject({ reason: "self_grant_mutation_forbidden" });
      await expect(
        changeAdminTitleAction(
          { grantId: ownGrant!.id, title: "campus_manager" },
          probeDeps(saCtx),
        ),
      ).rejects.toMatchObject({ reason: "self_grant_mutation_forbidden" });
      await expect(
        inviteStaffAdminAction(
          {
            campusId: fixtureSet.campuses.J.id,
            name: "Me",
            email: sa.viewer.email,
            title: "campus_manager",
            domainException: true,
            exceptionReason: "Trying to grant myself access.",
          },
          probeDeps(saCtx),
        ),
      ).rejects.toMatchObject({ reason: "self_grant_mutation_forbidden" });
      const [stillActive] = await tx
        .select({ revokedAt: schema.roleAssignment.revokedAt })
        .from(schema.roleAssignment)
        .where(eq(schema.roleAssignment.id, ownGrant!.id));
      expect(stillActive?.revokedAt).toBeNull();

      // Role changes need sign-in or /reauth within 15 minutes (plan.md §10.1 item 3).
      const stale: Viewer = {
        ...sa.viewer,
        session: {
          ...sa.viewer.session,
          createdAt: new Date(Date.now() - 20 * 60_000),
          reauthAt: null,
        },
      };
      const [caGGrant] = await tx
        .select({ id: schema.roleAssignment.id })
        .from(schema.roleAssignment)
        .where(eq(schema.roleAssignment.userId, caG.userId!));
      await expect(
        changeAdminTitleAction(
          { grantId: caGGrant!.id, title: "faculty_coordinator" },
          probeDeps(ctxFor(stale)),
        ),
      ).rejects.toThrow(/Re-authentication within 15 minutes/);
    }));

  it("global settings: SA only, fresh re-auth required, and settings.update audits before and after", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { caG, presG, stuG1, sa } = fixtureSet.fixtures;
      if (!sa.viewer.authenticated) throw new Error("expected an authenticated Super Admin");
      const ctxFor = (viewer: Viewer) => ({ tx, fixtures: fixtureSet, viewer });

      // Campus admins and students are denied on every settings mutation.
      for (const actor of [caG, presG, stuG1]) {
        await expect(
          addEmailDomainAction(
            { domain: "denied.example.test", kind: "student", campusHintId: null },
            probeDeps(ctxFor(actor.viewer)),
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
          updateAccessSettingsAction(
            { crossCampus: false, studentScope: "campus" },
            probeDeps(ctxFor(actor.viewer)),
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
          updatePrivacySettingsAction(
            { audiences: { "student_profile.bio": "campus_admin_student" } },
            probeDeps(ctxFor(actor.viewer)),
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);
      }

      // Stale Super Admin sessions must re-authenticate within 15 minutes.
      const stale: Viewer = {
        ...sa.viewer,
        session: {
          ...sa.viewer.session,
          createdAt: new Date(Date.now() - 20 * 60_000),
          reauthAt: null,
        },
      };
      await expect(
        updateSecuritySettingsAction({ requireMfaForCampusAdmins: true }, probeDeps(ctxFor(stale))),
      ).rejects.toThrow(/Re-authentication within 15 minutes/);
      await expect(
        updatePrivacySettingsAction(
          { audiences: { "student_profile.bio": "campus_admin_student" } },
          probeDeps(ctxFor(stale)),
        ),
      ).rejects.toThrow(/Re-authentication within 15 minutes/);

      // Widening past maxAudience or setting anonymous is rejected on the server.
      await expect(
        updatePrivacySettingsAction(
          { audiences: { "student.rollNo": "members" } },
          probeDeps(ctxFor(sa.viewer)),
        ),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        updatePrivacySettingsAction(
          { audiences: { "student_profile.bio": "anonymous" } },
          probeDeps(ctxFor(sa.viewer)),
        ),
      ).rejects.toBeInstanceOf(ValidationError);

      // Fresh SA change writes a settings.update audit row with before and after values.
      await updateAccessSettingsAction(
        { crossCampus: false, studentScope: "all" },
        probeDeps(ctxFor(sa.viewer)),
      );
      await updatePrivacySettingsAction(
        { audiences: { "student_profile.bio": "campus_admin_student" } },
        probeDeps(ctxFor(sa.viewer)),
      );
      const audits = await tx
        .select({
          action: schema.auditLog.action,
          entityType: schema.auditLog.entityType,
          before: schema.auditLog.before,
          after: schema.auditLog.after,
        })
        .from(schema.auditLog)
        .where(eq(schema.auditLog.actorUserId, sa.userId!));
      expect(audits).toContainEqual({
        action: "settings.update",
        entityType: "system_setting",
        before: { "directory.crossCampus": true, "leaderboard.studentScope": "cohort" },
        after: { "directory.crossCampus": false, "leaderboard.studentScope": "all" },
      });
      expect(audits).toContainEqual({
        action: "settings.update",
        entityType: "system_setting",
        before: { "privacy.fieldAudience": {} },
        after: { "privacy.fieldAudience": { "student_profile.bio": "campus_admin_student" } },
      });
    }));

  it("enforces DS-1 cross-campus isolation via tamper() helpers, audits authz.denied, and verifies audience forbiddenKeys", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { stuG1, stuJ1, caG, presG, caJ, sa } = fixtureSet.fixtures;

      // 1. Cross-campus read & list tampering: caG cannot read stuJ1 via DAL (returns 404 NotFoundError),
      //    nor scope a list query to campus J via requestedCampusId (returns 403 ForbiddenError)
      const caGScope = await scopeFor(caG.viewer, "students", "read", { db: tx });
      await expect(getStudentById(caGScope, stuJ1.studentId!, tx)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(
        scopeFor(caG.viewer, "students", "read", {
          db: tx,
          requestedCampusId: fixtureSet.campuses.J.id,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      const caGList = await listStudents(caGScope, undefined, tx);
      expect(caGList.rows.every((s) => s.campusId === fixtureSet.campuses.G.id)).toBe(true);
      expect(caGList.rows.some((s) => s.id === stuJ1.studentId)).toBe(false);

      const caJScope = await scopeFor(caJ.viewer, "students", "read", { db: tx });
      await expect(getStudentById(caJScope, stuG1.studentId!, tx)).rejects.toBeInstanceOf(
        NotFoundError,
      );

      // 2. President dual-role (CR-09 / AC-ROLE-02): keeps own student profile + G campus admin,
      //    blocked from campus J (scope part) and sees campus_admin_student fields (no default phone).
      const presScope = await scopeFor(presG.viewer, "students", "read", { db: tx });
      expect(presScope.campusIds).toEqual([fixtureSet.campuses.G.id]);
      await expect(
        scopeFor(presG.viewer, "students", "read", {
          db: tx,
          requestedCampusId: fixtureSet.campuses.J.id,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      const presOwnProfileScope = await scopeFor(presG.viewer, "profile", "read", { db: tx });
      expect(presOwnProfileScope.ownStudentId).toBe(presG.studentId);
      const presList = await listStudents(presScope, undefined, tx);
      expect(presList.rows.some((s) => s.id === stuG1.studentId)).toBe(true);
      expect(presList.rows.some((s) => s.id === stuJ1.studentId)).toBe(false);
      assertNoForbiddenKeys(
        presList.rows,
        ["phone", "userId", "deactivationReason"],
        "presG students",
      );

      // 3. Super Admin sees all campuses via DAL and can filter without narrowing grant scope (DS-5)
      const saScope = await scopeFor(sa.viewer, "students", "read", { db: tx });
      expect(saScope.campusIds).toBe("all");
      const saList = await listStudents(saScope, undefined, tx);
      expect(saList.rows.some((s) => s.id === stuG1.studentId)).toBe(true);
      expect(saList.rows.some((s) => s.id === stuJ1.studentId)).toBe(true);

      // 4. tamper() rewrites path, query, body, FormData, and Request without mutating inputs
      const originalBody = { campusId: fixtureSet.campuses.G.id, studentId: stuG1.studentId! };
      const tamperedBody = tamper.body(originalBody, {
        campusId: fixtureSet.campuses.J.id,
        studentId: stuJ1.studentId!,
      });
      expect(originalBody.campusId).toBe(fixtureSet.campuses.G.id);
      expect(tamperedBody.campusId).toBe(fixtureSet.campuses.J.id);
      expect(tamperedBody.studentId).toBe(stuJ1.studentId);

      const tamperedPath = tamper.path(
        `/campuses/${fixtureSet.campuses.G.id}/students/${stuG1.studentId}`,
        {
          campusId: fixtureSet.campuses.J.id,
          studentId: stuJ1.studentId!,
        },
      );
      expect(tamperedPath).toBe(
        `/campuses/${fixtureSet.campuses.J.id}/students/${stuJ1.studentId}`,
      );

      const tamperedQueryUrl = tamper.query("/api/v1/students?page=1", {
        campusId: fixtureSet.campuses.J.id,
        studentId: stuJ1.studentId!,
      });
      expect(tamperedQueryUrl).toContain(`campusId=${fixtureSet.campuses.J.id}`);
      expect(tamperedQueryUrl).toContain(`studentId=${stuJ1.studentId}`);
      expect(tamperedQueryUrl).toContain("page=1");

      const fd = new FormData();
      fd.set("campusId", fixtureSet.campuses.G.id);
      const tamperedFd = tamper.formData(fd, { campusId: fixtureSet.campuses.J.id });
      expect(tamperedFd.get("campusId")).toBe(fixtureSet.campuses.J.id);
      expect(fd.get("campusId")).toBe(fixtureSet.campuses.G.id);

      // 5. Execute tampered routeHandler + action requests as caG targeting campus J -> 403 + authz.denied audit
      const campusScopedAction = action(
        {
          key: "test.matrix.students.tamper_probe",
          module: "students",
          policy: async (_viewer, input, ctx) => {
            const scope = await ctx.scopeFor("students", "write", {
              requestedCampusId: input.campusId,
            });
            return { scope };
          },
        },
        z.object({ campusId: z.string().uuid(), studentId: z.string().uuid().optional() }),
        ({ policy }) => Promise.resolve({ campusIds: policy.scope.campusIds }),
        {
          db: tx,
          withTransaction: (fn) => fn(tx as never),
        },
      );

      const campusScopedRoute = routeHandler(
        {
          key: "test.matrix.api.tamper_probe",
          module: "students",
          policy: async (_viewer, input, ctx) => {
            const scope = await ctx.scopeFor("students", "write", {
              requestedCampusId: input.campusId,
            });
            return { scope };
          },
        },
        z.object({ campusId: z.string().uuid(), studentId: z.string().uuid().optional() }),
        ({ policy }) => Promise.resolve(Response.json({ campusIds: policy.scope.campusIds })),
        {
          db: tx,
          withTransaction: (fn) => fn(tx as never),
        },
      );

      // Re-registering test-only probe keys into matrix expectation doesn't pollute coverage test
      // because coverage test runs before this test; even better, test rejection + audit row!
      await expect(
        campusScopedAction(tamper.campusId(originalBody, fixtureSet.campuses.J.id), {
          getViewer: () => Promise.resolve(caG.viewer),
          requestId: "req-matrix-tamper-action",
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      const validReq = new Request(`${fixtureSet.baseURL}/api/v1/probe`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: fixtureSet.baseURL,
          cookie: caG.cookie ?? "",
          "x-request-id": "req-matrix-tamper-route",
        },
        body: JSON.stringify(originalBody),
      });
      const tamperedReq = await tamper.request(validReq, {
        campusId: fixtureSet.campuses.J.id,
        studentId: stuJ1.studentId!,
      });
      const routeRes = await campusScopedRoute(tamperedReq, {
        getViewer: () => Promise.resolve(caG.viewer),
      });
      expect(routeRes.status).toBe(403);

      const deniedRows = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "authz.denied"));
      expect(deniedRows.length).toBeGreaterThanOrEqual(2);

      // 6. Field projector key enforcement across audiences (stuG1 vs stuG2 member vs anonymous)
      const [rawStuG1] = await tx
        .select()
        .from(schema.student)
        .where(eq(schema.student.id, stuG1.studentId!));
      const [rawCampusG] = await tx
        .select()
        .from(schema.campus)
        .where(eq(schema.campus.id, fixtureSet.campuses.G.id));

      const audiences: readonly Audience[] = [
        "anonymous",
        "members",
        "campus_admin_student",
        "campus_admin_staff",
        "super_admin",
        "self",
      ];
      for (const audience of audiences) {
        const projectedCampus = project(
          rawCampusG as unknown as Record<string, unknown>,
          "campus",
          audience,
        );
        const allowedCampus = new Set(allowedKeysFor("campus", audience));
        for (const key of Object.keys(projectedCampus)) {
          expect(allowedCampus.has(key)).toBe(true);
        }

        const projectedStudent = project(
          rawStuG1 as unknown as Record<string, unknown>,
          "student",
          audience,
        );
        const allowedStudent = new Set(allowedKeysFor("student", audience));
        for (const key of Object.keys(projectedStudent)) {
          expect(allowedStudent.has(key)).toBe(true);
        }
        if (audience === "anonymous") {
          expect(Object.keys(projectedStudent)).toEqual([]);
        }
        if (audience === "members") {
          assertNoForbiddenKeys(
            projectedStudent,
            ["rollNo", "officialEmail", "phone", "userId", "deactivationReason"],
            "student projected for members",
          );
        }
      }
    }));

  it("student lists (/admin/students, /hq/students): audience projection, ?campusId= tamper, and DS-1 audit", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { anon, stuG1, stuJ1, caG, presG, caJ, sa } = fixtureSet.fixtures;
      const adminRow = AUTHZ_MATRIX.find((r) => r.key === "route.admin.students")!;
      const hqRow = AUTHZ_MATRIX.find((r) => r.key === "route.hq.students")!;

      for (const id of AUTHZ_FIXTURE_IDS) {
        const entry = fixtureSet.fixtures[id];
        const adminRes = await loadAdminStudentsPage(entry.viewer, {}, { db: tx });
        expect(adminRes.allowed, `admin list (${id})`).toBe(adminRow.outcomes[id] === "allow");
        if (adminRes.allowed) {
          assertNoForbiddenKeys(
            adminRes.result.rows,
            adminRow.forbiddenKeys?.[entry.audience],
            `route.admin.students (${id})`,
          );
        }

        const hqRes = await loadHqStudentsPage(entry.viewer, {}, { db: tx });
        expect(hqRes.allowed, `hq list (${id})`).toBe(hqRow.outcomes[id] === "allow");
        if (hqRes.allowed) {
          assertNoForbiddenKeys(
            hqRes.result.rows,
            hqRow.forbiddenKeys?.[entry.audience],
            `route.hq.students (${id})`,
          );
        }
      }

      // Campus scoping check: caG sees G only; caJ sees J only; sa sees both.
      const caGPage = await loadAdminStudentsPage(caG.viewer, {}, { db: tx });
      if (!caGPage.allowed) throw new Error("expected caG allowed");
      expect(caGPage.result.rows.every((s) => s.campusId === fixtureSet.campuses.G.id)).toBe(true);
      expect(caGPage.result.rows.some((s) => s.id === stuJ1.studentId)).toBe(false);

      const caJPage = await loadAdminStudentsPage(caJ.viewer, {}, { db: tx });
      if (!caJPage.allowed) throw new Error("expected caJ allowed");
      expect(caJPage.result.rows.every((s) => s.campusId === fixtureSet.campuses.J.id)).toBe(true);
      expect(caJPage.result.rows.some((s) => s.id === stuG1.studentId)).toBe(false);

      const hqAll = await loadHqStudentsPage(sa.viewer, {}, { db: tx });
      if (!hqAll.allowed) throw new Error("expected sa allowed");
      expect(hqAll.result.rows.some((s) => s.id === stuG1.studentId)).toBe(true);
      expect(hqAll.result.rows.some((s) => s.id === stuJ1.studentId)).toBe(true);

      const hqFiltered = await loadHqStudentsPage(
        sa.viewer,
        {},
        { db: tx, hqCampusCookieId: fixtureSet.campuses.J.id },
      );
      if (!hqFiltered.allowed) throw new Error("expected sa filtered allowed");
      expect(hqFiltered.result.rows.every((s) => s.campusId === fixtureSet.campuses.J.id)).toBe(
        true,
      );

      // Tamper test for ?campusId=: caG and presG tampering with campus J -> denied + authz.denied
      for (const actor of [caG, presG]) {
        const tamperedUrl = tamper.query("/admin/students", { campusId: fixtureSet.campuses.J.id });
        const tamperedParams = new URL(tamperedUrl, "http://localhost").searchParams;
        const tampered = await loadAdminStudentsPage(actor.viewer, tamperedParams, {
          db: tx,
          requestId: `tamper-${actor.id}`,
        });
        expect(tampered.allowed).toBe(false);
      }

      const deniedAudits = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "authz.denied"));
      expect(
        deniedAudits.some(
          (a) =>
            a.actorUserId === caG.userId &&
            (a.meta as { requestedCampusId?: string } | null)?.requestedCampusId ===
              fixtureSet.campuses.J.id,
        ),
      ).toBe(true);
      expect(
        deniedAudits.some(
          (a) =>
            a.actorUserId === presG.userId &&
            (a.meta as { requestedCampusId?: string } | null)?.requestedCampusId ===
              fixtureSet.campuses.J.id,
        ),
      ).toBe(true);

      void anon;
    }));

  it("student detail & actions (8.3): cross-campus target → 404, cross-campus create/transfer → 403 + authz.denied, forbiddenKeys enforced", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { stuG1, stuJ1, caG, presG, caJ, sa } = fixtureSet.fixtures;
      const adminDetailRow = AUTHZ_MATRIX.find((r) => r.key === "route.admin.student_detail")!;
      const hqDetailRow = AUTHZ_MATRIX.find((r) => r.key === "route.hq.student_detail")!;

      for (const id of AUTHZ_FIXTURE_IDS) {
        const entry = fixtureSet.fixtures[id];
        const targetId = id === "caJ" || id === "stuJ1" ? stuJ1.studentId! : stuG1.studentId!;
        const adminPage = await loadAdminStudentDetailPage(entry.viewer, targetId, { db: tx });
        expect(adminPage.status === "ok", `admin detail (${id})`).toBe(
          adminDetailRow.outcomes[id] === "allow",
        );
        if (adminPage.status === "ok") {
          assertNoForbiddenKeys(
            adminPage.detail,
            adminDetailRow.forbiddenKeys?.[entry.audience],
            `route.admin.student_detail (${id})`,
          );
          assertNoForbiddenKeys(
            adminPage.activity,
            adminDetailRow.forbiddenKeys?.[entry.audience],
            `route.admin.student_detail activity (${id})`,
          );
        }

        const hqPage = await loadHqStudentDetailPage(entry.viewer, stuG1.studentId!, { db: tx });
        expect(hqPage.status === "ok", `hq detail (${id})`).toBe(
          hqDetailRow.outcomes[id] === "allow",
        );
        if (hqPage.status === "ok") {
          assertNoForbiddenKeys(
            hqPage.detail,
            hqDetailRow.forbiddenKeys?.[entry.audience],
            `route.hq.student_detail (${id})`,
          );
        }
      }

      // Cross-campus detail page → 404 (not_found)
      for (const actor of [caG, presG]) {
        const otherCampusDetail = await loadAdminStudentDetailPage(actor.viewer, stuJ1.studentId!, {
          db: tx,
        });
        expect(otherCampusDetail.status).toBe("not_found");
      }
      const caJOther = await loadAdminStudentDetailPage(caJ.viewer, stuG1.studentId!, { db: tx });
      expect(caJOther.status).toBe("not_found");

      const ctxFor = (viewer: Viewer) => probeDeps({ tx, fixtures: fixtureSet, viewer });
      await tx
        .insert(schema.allowedEmailDomain)
        .values({ domain: "msot.example.edu", kind: "student", active: true })
        .onConflictDoNothing();

      // Cross-campus write actions on stuJ1 as caG / presG → NotFoundError (404)
      for (const actor of [caG, presG]) {
        await expect(
          updateStudentAction(
            {
              studentId: stuJ1.studentId!,
              rollNo: "TAMPER-1",
              fullName: "Tamper",
              officialEmail: "tamper1@msot.example.edu",
              batchId: fixtureSet.batches.J1.id,
              sectionId: fixtureSet.sections.J1A.id,
            },
            ctxFor(actor.viewer),
          ),
        ).rejects.toBeInstanceOf(NotFoundError);

        await expect(
          deactivateStudentAction(
            { studentId: stuJ1.studentId!, reason: "Tamper cross-campus" },
            ctxFor(actor.viewer),
          ),
        ).rejects.toBeInstanceOf(NotFoundError);

        await expect(
          reactivateStudentAction(
            { studentId: stuJ1.studentId!, reason: "Tamper cross-campus" },
            ctxFor(actor.viewer),
          ),
        ).rejects.toBeInstanceOf(NotFoundError);

        await expect(
          resendStudentActivationAction({ studentId: stuJ1.studentId! }, ctxFor(actor.viewer)),
        ).rejects.toBeInstanceOf(NotFoundError);

        // Cross-campus campusId on create → ForbiddenError (403)
        await expect(
          createStudentAction(
            {
              campusId: fixtureSet.campuses.J.id,
              rollNo: "TAMPER-NEW",
              fullName: "Tamper New",
              officialEmail: "tampernew@msot.example.edu",
              batchId: fixtureSet.batches.J1.id,
              sectionId: fixtureSet.sections.J1A.id,
            },
            ctxFor(actor.viewer),
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);

        // HQ-only transfer → ForbiddenError (403)
        await expect(
          transferStudentAction(
            {
              studentId: stuG1.studentId!,
              targetCampusId: fixtureSet.campuses.J.id,
              targetBatchId: fixtureSet.batches.J1.id,
              reason: "Tamper transfer",
            },
            ctxFor(actor.viewer),
          ),
        ).rejects.toBeInstanceOf(ForbiddenError);
      }

      // Self-deactivation as presG → ForbiddenError (403)
      await expect(
        deactivateStudentAction(
          { studentId: presG.studentId!, reason: "Self tamper" },
          ctxFor(presG.viewer),
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Clean unused sa variable reference
      expect(sa.viewer.authenticated).toBe(true);
    }));

  it("streaming CSV export endpoint (8.4): audits export.csv, rejects cross-campus tamper & unknown lists/filters, denies students", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { stuG1, stuJ1, caG, presG, sa } = fixtureSet.fixtures;
      if (
        !stuG1.viewer.authenticated ||
        !stuG1.viewer.student ||
        !stuJ1.viewer.authenticated ||
        !stuJ1.viewer.student
      ) {
        throw new Error("Expected student fixtures");
      }
      const stuG1Roll = stuG1.viewer.student.rollNo;
      const stuJ1Roll = stuJ1.viewer.student.rollNo;

      const depsFor = (viewer: Viewer) => ({
        db: tx,
        getViewer: () => Promise.resolve(viewer),
        withTransaction: <T>(fn: (t: never) => Promise<T>) => fn(tx as never),
      });

      // Campus Admin exports students with multi-value status filter & paging params ignored
      const caRes = await handleGetExportCsv(
        new Request(
          `${fixtureSet.baseURL}/api/v1/exports/students.csv?page=99&pageSize=25&status=active&status=invited`,
          { headers: { "x-request-id": "00000000-0000-4000-8000-000000000001" } },
        ),
        depsFor(caG.viewer),
      );
      expect(caRes.status).toBe(200);
      const caBytes = new Uint8Array(await caRes.arrayBuffer());
      expect(caBytes[0]).toBe(0xef);
      expect(caBytes[1]).toBe(0xbb);
      expect(caBytes[2]).toBe(0xbf);
      const caBody = new TextDecoder().decode(caBytes.subarray(3));
      expect(caBody).toContain(stuG1Roll);
      expect(caBody).not.toContain(stuJ1Roll);

      // Audit row verified for export.csv
      const exportAudits = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "export.csv"));
      const caAudit = exportAudits.find(
        (a) => a.requestId === "00000000-0000-4000-8000-000000000001",
      );
      expect(caAudit).toBeDefined();
      expect(caAudit?.entityType).toBe("export");
      expect(caAudit?.campusId).toBe(fixtureSet.campuses.G.id);
      expect(caAudit?.meta).toMatchObject({
        list_key: "students",
        filters: { status: ["active", "invited"] },
        contains_sensitive: true,
      });
      const metaObj = caAudit?.meta as { row_count: number; columns: string[] };
      expect(metaObj.row_count).toBeGreaterThanOrEqual(2);
      expect(metaObj.columns).toContain("phone");

      // President (campus_admin_student) export drops staff-only contact/deactivation columns
      const presRes = await handleGetExportCsv(
        new Request(`${fixtureSet.baseURL}/api/v1/exports/students.csv`, {
          headers: { "x-request-id": "00000000-0000-4000-8000-000000000002" },
        }),
        depsFor(presG.viewer),
      );
      expect(presRes.status).toBe(200);
      await presRes.text();
      const presAudit = (
        await tx.select().from(schema.auditLog).where(eq(schema.auditLog.action, "export.csv"))
      ).find((a) => a.requestId === "00000000-0000-4000-8000-000000000002");
      expect((presAudit?.meta as { columns: string[] }).columns).not.toContain("phone");

      // Campus Admin tampering ?campusId=<J> → 403 + authz.denied
      const tamperRes = await handleGetExportCsv(
        new Request(
          `${fixtureSet.baseURL}/api/v1/exports/students.csv?campusId=${fixtureSet.campuses.J.id}`,
          { headers: { "x-request-id": "exp-tamper-1" } },
        ),
        depsFor(caG.viewer),
      );
      expect(tamperRes.status).toBe(403);

      // Student denied → 403 + authz.denied
      const stuRes = await handleGetExportCsv(
        new Request(`${fixtureSet.baseURL}/api/v1/exports/students.csv`, {
          headers: { "x-request-id": "exp-stu-1" },
        }),
        depsFor(stuG1.viewer),
      );
      expect(stuRes.status).toBe(403);
      const studentRankingRes = await handleGetExportCsv(
        new Request(`${fixtureSet.baseURL}/api/v1/exports/rankings.leetcode.csv`, {
          headers: { "x-request-id": "exp-stu-ranking-1" },
        }),
        depsFor(stuG1.viewer),
      );
      expect(studentRankingRes.status).toBe(403);

      // Unknown list → 404; invalid filter → 422
      const unknownRes = await handleGetExportCsv(
        new Request(`${fixtureSet.baseURL}/api/v1/exports/nonexistent.csv`),
        depsFor(sa.viewer),
      );
      expect(unknownRes.status).toBe(404);

      const badFilterRes = await handleGetExportCsv(
        new Request(`${fixtureSet.baseURL}/api/v1/exports/students.csv?unknownFilter=1`),
        depsFor(sa.viewer),
      );
      expect(badFilterRes.status).toBe(422);

      // HQ can export across campuses or filtered by campusId
      const hqRes = await handleGetExportCsv(
        new Request(
          `${fixtureSet.baseURL}/api/v1/exports/students.csv?campusId=${fixtureSet.campuses.J.id}`,
        ),
        depsFor(sa.viewer),
      );
      expect(hqRes.status).toBe(200);
      const hqCsv = await hqRes.text();
      expect(hqCsv).toContain(stuJ1Roll);
      expect(hqCsv).not.toContain(stuG1Roll);
    }));
  it("student CSV import (9.3): another campus's job is 404 everywhere, cross-campus upload is 403, audits written", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { caG, caJ, presG, stuG1, sa } = fixtureSet.fixtures;
      await prepareImportWorld(tx, fixtureSet);
      const deps = (viewer: Viewer) => ({
        db: tx,
        getViewer: () => Promise.resolve(viewer),
        withTransaction: (fn: (t: never) => Promise<unknown>) => fn(tx as never),
        headers: new Headers({ "x-request-id": "matrix-import" }),
      });

      // Campus G admin uploads into G (campus from the grant) and the dry run is audited.
      const uploaded = await uploadStudentImportAction(
        {
          fileName: "g.csv",
          bytes: new TextEncoder().encode(
            `roll_no,name,email,year\nIMP-G-1,DEMO G One,impg1@${IMPORT_PROBE_DOMAIN},1\n`,
          ),
        },
        deps(caG.viewer) as never,
      );
      expect(uploaded.campusId).toBe(fixtureSet.campuses.G.id);
      const dryAudit = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, uploaded.jobId));
      expect(dryAudit.map((a) => a.action)).toContain("import.dry_run");

      // Campus J admin: the G job does not exist for them (page, confirm, emails).
      expect((await loadImportJobPage(caJ.viewer, "admin", uploaded.jobId, {}, tx)).status).toBe(
        "not_found",
      );
      await expect(
        confirmStudentImportAction({ jobId: uploaded.jobId }, deps(caJ.viewer) as never),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        sendStudentImportActivationsAction({ jobId: uploaded.jobId }, deps(caJ.viewer) as never),
      ).rejects.toBeInstanceOf(NotFoundError);
      // ...and naming campus G in an upload is refused (403) and audited as authz.denied.
      await expect(
        uploadStudentImportAction(
          {
            fileName: "tamper.csv",
            bytes: new TextEncoder().encode("roll_no\nX-1\n"),
            campusId: fixtureSet.campuses.G.id,
          },
          deps(caJ.viewer) as never,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Students cannot open or act on import jobs.
      expect((await loadImportJobPage(stuG1.viewer, "admin", uploaded.jobId, {}, tx)).status).toBe(
        "denied",
      );
      await expect(
        confirmStudentImportAction({ jobId: uploaded.jobId }, deps(stuG1.viewer) as never),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // The President of G and HQ can see it; HQ in the HQ zone, the President in /admin.
      expect((await loadImportJobPage(presG.viewer, "admin", uploaded.jobId, {}, tx)).status).toBe(
        "ok",
      );
      expect((await loadImportJobPage(sa.viewer, "hq", uploaded.jobId, {}, tx)).status).toBe("ok");
      expect((await loadImportJobPage(sa.viewer, "admin", uploaded.jobId, {}, tx)).status).toBe(
        "denied",
      );

      // Campus G admin confirms: applied, audited as import.apply with counts.
      const applied = await confirmStudentImportAction(
        { jobId: uploaded.jobId },
        deps(caG.viewer) as never,
      );
      expect(applied.outcome).toBe("applied");
      const applyAudit = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, uploaded.jobId));
      const row = applyAudit.find((a) => a.action === "import.apply");
      expect(row?.meta).toMatchObject({ outcome: "applied", createCount: 1, createdStudents: 1 });
    }));

  it("platform handles (10.2): cross-campus correction → 404, self-link is own-record only, conflicts flagged and audited", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { caG, caJ, presG, stuG1, stuG2, stuJ1, sa } = fixtureSet.fixtures;
      const deps = (viewer: Viewer) => ({
        db: tx,
        getViewer: () => Promise.resolve(viewer),
        withTransaction: (fn: (t: never) => Promise<unknown>) => fn(tx as never),
        headers: new Headers({ "x-request-id": "matrix-handles" }),
      });
      const stuJ1Id = stuJ1.studentId!;
      const stuG2Id = stuG2.studentId!;

      // Campus G admin / President correcting a campus J student's handle → 404, nothing written.
      for (const actor of [caG, presG]) {
        await expect(
          correctStudentHandleAction(
            { studentId: stuJ1Id, platform: "codeforces", intent: "save", value: "tamper_cf" },
            deps(actor.viewer) as never,
          ),
        ).rejects.toBeInstanceOf(NotFoundError);
      }
      // Campus J admin cannot touch campus G either; students are denied outright.
      await expect(
        correctStudentHandleAction(
          { studentId: stuG2Id, platform: "codeforces", intent: "clear", value: null },
          deps(caJ.viewer) as never,
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        correctStudentHandleAction(
          { studentId: stuG2Id, platform: "codeforces", intent: "save", value: "x_cf" },
          deps(stuG1.viewer) as never,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
      const tampered = await tx
        .select()
        .from(schema.externalAccount)
        .where(eq(schema.externalAccount.handleNormalized, "tamper_cf"));
      expect(tampered).toHaveLength(0);

      // Own-campus correction and HQ correction are audited as student.update.
      const corrected = await correctStudentHandleAction(
        {
          studentId: stuG2Id,
          platform: "codeforces",
          intent: "save",
          value: "codeforces.com/profile/fixed_cf",
        },
        deps(caG.viewer) as never,
      );
      expect(corrected).toMatchObject({ status: "linked", after: { handle: "fixed_cf" } });
      await correctStudentHandleAction(
        { studentId: stuJ1Id, platform: "gfg", intent: "save", value: "hq_fixed_gfg" },
        deps(sa.viewer) as never,
      );
      const audits = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "student.update"));
      const handleAudits = audits.filter(
        (a) => (a.meta as { source?: string } | null)?.source === "handle_correction",
      );
      expect(handleAudits.map((a) => a.entityId).sort()).toEqual([stuG2Id, stuJ1Id].sort());
      expect(handleAudits.find((a) => a.entityId === stuG2Id)?.after).toEqual({
        handles: {
          codeforces: { handle: "fixed_cf", url: "https://codeforces.com/profile/fixed_cf" },
        },
      });

      // A self-link cannot name another student: the schema is strict (no studentId field).
      await expect(
        linkOwnHandleAction(
          { platform: "codeforces", input: "own_cf", studentId: stuG2Id },
          deps(stuG1.viewer) as never,
        ),
      ).rejects.toThrow();
      // stuJ1 claims stuG2's corrected handle → refused, flag raised, audited with the conflict.
      const conflict = await linkOwnHandleAction(
        { platform: "codeforces", input: "FIXED_CF" },
        deps(stuJ1.viewer) as never,
      );
      expect(conflict.status).toBe("conflict");
      assertNoForbiddenKeys(
        conflict,
        ["holder", "rollNo", "officialEmail", "phone"],
        "self-service handle conflict",
      );
      const flags = await tx
        .select()
        .from(schema.handleConflict)
        .where(eq(schema.handleConflict.claimantStudentId, stuJ1Id));
      expect(flags).toHaveLength(1);
      const linkAudit = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "handle.link"));
      expect(linkAudit.at(-1)?.meta).toMatchObject({ status: "conflict", platform: "codeforces" });

      // The holder's campus admin can resolve it; the claimant's identity on campus J stays hidden.
      const pageG = await loadAdminStudentDetailPage(caG.viewer, stuG2Id, { db: tx });
      expect(pageG.status === "ok" && pageG.handleConflicts).toEqual([
        expect.objectContaining({ role: "holder", otherStudent: null }),
      ]);
      await resolveHandleConflictAction(
        { conflictId: flags[0]!.id, studentId: stuG2Id, note: null },
        deps(caG.viewer) as never,
      );
      const pageAfter = await loadAdminStudentDetailPage(caG.viewer, stuG2Id, { db: tx });
      expect(pageAfter.status === "ok" && pageAfter.handleConflicts).toEqual([]);
    }));

  it("incomplete-student fixture (10.3): member pages → onboarding, practice and onboarding open, member DAL throws ProfileIncomplete", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { stuG1, stuG3 } = fixtureSet.fixtures;
      if (!stuG3.viewer.authenticated || !stuG3.viewer.student || !stuG1.viewer.authenticated) {
        throw new Error("expected authenticated student fixtures");
      }
      // stuG3 has every required link but never finished onboarding.
      await tx
        .update(schema.studentProfile)
        .set({ profileCompletedAt: null })
        .where(eq(schema.studentProfile.studentId, stuG3.studentId!));
      const incomplete: AuthenticatedViewer = {
        ...stuG3.viewer,
        student: { ...stuG3.viewer.student, profileComplete: false },
      };

      // Routes: the real member gate.
      for (const [key, expected] of Object.entries(INCOMPLETE_STUDENT_EXPECTATIONS.routes)) {
        const entry = ROUTE_MANIFEST.find((r) => r.key === key);
        if (!entry) throw new Error(`unknown route ${key}`);
        expect(evaluateZoneAccess(incomplete, "app", entry.samplePath), key).toBe(expected);
      }
      // Practice and public pages are outside /app: the proxy lets them through and the practice
      // scope resolves without a profile check (AC-AUTH-05).
      const practice = proxy(
        buildRequest(fixtureSet.baseURL, "/practice", { cookie: stuG3.cookie }),
      );
      expect(practice.headers.get("x-middleware-next")).toBe("1");
      await expect(scopeFor(incomplete, "practice", "read", { db: tx })).resolves.toBeTruthy();

      // A member DAL call refuses the incomplete student on the server; a complete student passes.
      await expect(loadMemberHome(incomplete, tx)).rejects.toBeInstanceOf(ProfileIncompleteError);
      await expect(scopeFor(incomplete, "directory", "read", { db: tx })).rejects.toBeInstanceOf(
        ProfileIncompleteError,
      );
      const home = await loadMemberHome(stuG1.viewer, tx);
      expect(home.campusLabel.length).toBeGreaterThan(0);

      // Actions: onboarding and handles stay available, admin capabilities stay denied.
      for (const [key, expected] of Object.entries(INCOMPLETE_STUDENT_EXPECTATIONS.actions)) {
        const probe = ACTION_PROBES[key];
        if (!probe) throw new Error(`no probe for ${key}`);
        const actual = await runActionProbe(
          tx,
          fixtureSet,
          incomplete,
          probe,
          `${key} (incomplete)`,
        );
        expect(actual, key).toBe(expected);
      }

      // Finishing onboarding set profile_completed_at and was audited.
      const [profile] = await tx
        .select({ at: schema.studentProfile.profileCompletedAt })
        .from(schema.studentProfile)
        .where(eq(schema.studentProfile.studentId, stuG3.studentId!));
      expect(profile?.at).toBeInstanceOf(Date);
      const completed = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "profile.complete"));
      expect(completed.some((a) => a.entityId === stuG3.studentId)).toBe(true);
    }));

  it("student directory (20.3): cross-campus on/off scope, ?campusId= tamper, and members forbiddenKeys", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { stuG1, stuJ1 } = fixtureSet.fixtures;
      if (!stuG1.viewer.authenticated) throw new Error("expected authenticated student");

      const crossScope = await scopeFor(stuG1.viewer, "directory", "read", {
        db: tx,
        studentContext: true,
      });
      const cross = await listDirectory(crossScope, {}, tx);
      expect(cross.rows.some((r) => r.id === stuG1.studentId)).toBe(true);
      expect(cross.rows.some((r) => r.id === stuJ1.studentId)).toBe(true);
      assertNoForbiddenKeys(
        cross.rows,
        [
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
          "privateNote",
          "mentorRating",
        ],
        "directory cross-campus",
      );

      await setSetting(tx, "directory.crossCampus", false);
      const localScope = await scopeFor(stuG1.viewer, "directory", "read", {
        db: tx,
        studentContext: true,
      });
      const local = await listDirectory(localScope, {}, tx);
      expect(local.rows.some((r) => r.id === stuG1.studentId)).toBe(true);
      expect(local.rows.some((r) => r.id === stuJ1.studentId)).toBe(false);
      await expect(
        scopeFor(stuG1.viewer, "directory", "read", {
          db: tx,
          studentContext: true,
          requestedCampusId: fixtureSet.campuses.J.id,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    }));

  it("AC-PROF-04 & AC-PROF-05 (20.4): member profile payload lacks forbiddenKeys, anonymous redirects with no payload, and pending items stay hidden", () =>
    withAuthzRollback(async (tx) => {
      const fixtureSet = await seedAuthzFixtures(tx);
      const { anon, stuG1, stuJ1 } = fixtureSet.fixtures;
      if (!stuG1.viewer.authenticated || !stuJ1.viewer.authenticated) {
        throw new Error("Expected authenticated student fixtures");
      }

      const [g1Profile] = await tx
        .select({ profileSlug: schema.studentProfile.profileSlug })
        .from(schema.studentProfile)
        .where(eq(schema.studentProfile.studentId, stuG1.studentId!));
      const slug = g1Profile!.profileSlug;

      // Seed review notes + verified & pending projects on stuG1.

      const now = new Date();
      const [verifiedProj, pendingProj] = await tx
        .insert(schema.workItem)
        .values([
          {
            studentId: stuG1.studentId!,
            campusId: fixtureSet.campuses.G.id,
            kind: "project",
            status: "pending",
            version: 1,
            title: "Matrix Verified Project",
            submittedAt: now,
          },
          {
            studentId: stuG1.studentId!,
            campusId: fixtureSet.campuses.G.id,
            kind: "project",
            status: "pending",
            version: 1,
            title: "Matrix Pending Project",
            submittedAt: now,
          },
        ])
        .returning();
      await tx.insert(schema.project).values([
        {
          workItemId: verifiedProj!.id,
          shortDesc: "Verified summary",
          longDesc: "Verified details",
          category: "personal",
          role: "Owner",
          techTags: ["Next.js"],
          liveUrl: "https://verified.example.test",
        },
        {
          workItemId: pendingProj!.id,
          shortDesc: "Pending summary",
          longDesc: "Should not appear",
          category: "personal",
          role: "Owner",
          techTags: ["Next.js"],
          liveUrl: "https://pending.example.test",
        },
      ]);
      await tx.insert(schema.workReview).values({
        workItemId: verifiedProj!.id,
        itemVersion: 1,
        reviewerUserId: fixtureSet.fixtures.caG.viewer.userId!,
        decision: "verified",
        mentorRating: 5,
        privateNote: "MATRIX_PRIVATE_NOTE",
      });
      await tx
        .update(schema.workItem)
        .set({ status: "verified", verifiedAt: now })
        .where(eq(schema.workItem.id, verifiedProj!.id));

      const { getStudentMemberProfile } = await import("@campus-msot/core/dal");
      const { loadStudentMemberProfile } = await import("@/lib/member-profile-page");

      // AC-PROF-05: anonymous visitor gets redirect to /login and zero payload from DAL/route.
      expect(evaluateZoneAccess(anon.viewer, "app", `/app/students/${slug}`)).toBe(
        "redirect_login",
      );
      const anonReq = buildRequest(fixtureSet.baseURL, `/app/students/${slug}`);
      const anonRes = proxy(anonReq);
      expect(anonRes.status).toBe(307);
      expect(anonRes.headers.get("location")).toContain(`/login?next=%2Fapp%2Fstudents%2F${slug}`);
      await expect(scopeFor(anon.viewer, "directory", "read", { db: tx })).rejects.toBeDefined();

      // AC-PROF-04: peer member loads profile via shared loader + DAL; forbiddenKeys absent; pending absent.
      const row = AUTHZ_MATRIX.find((r) => r.key === "route.app.student_profile")!;
      const loaded = await loadStudentMemberProfile(stuJ1.viewer, slug, tx);
      expect(loaded.kind).toBe("ok");
      if (loaded.kind !== "ok") throw new Error("Expected ok profile load");
      expect(loaded.profile.isOwn).toBe(false);
      expect(loaded.profile.projects.map((p) => p.title)).toEqual(["Matrix Verified Project"]);
      assertNoForbiddenKeys(loaded.profile, row.forbiddenKeys?.members, "AC-PROF-04 peer view");
      expect(JSON.stringify(loaded.profile)).not.toContain("Matrix Pending Project");
      expect(JSON.stringify(loaded.profile)).not.toContain("MATRIX_PRIVATE_NOTE");

      // Own profile via this route returns the members view (same projector & forbiddenKeys).
      const ownScope = await scopeFor(stuG1.viewer, "directory", "read", {
        db: tx,
        studentContext: true,
      });
      const ownLoaded = await getStudentMemberProfile(ownScope, slug, tx);
      expect(ownLoaded.isOwn).toBe(true);
      assertNoForbiddenKeys(ownLoaded, row.forbiddenKeys?.members, "AC-PROF-04 own members view");
    }));
});
