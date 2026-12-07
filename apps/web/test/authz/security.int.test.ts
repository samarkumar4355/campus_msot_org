import { randomUUID } from "node:crypto";
import { readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { eq, and, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  getRegisteredActions,
  scopeFor,
  ROUTE_MANIFEST,
  allowedKeysFor,
  ForbiddenError,
  NotFoundError,
  type ActionRuntimeDeps,
  type RouteHandlerDeps,
} from "@campus-msot/core/authz";
import {
  schema,
  seedAuthzFixtures,
  withAuthzRollback,
  tamper,
} from "@campus-msot/core/authz/testing";
import { getAdminClub, getMemberClubBySlug } from "@campus-msot/core/clubs";
import {
  getStudentDetail,
  getStudentMemberProfile,
  getHqCampusBySlug,
} from "@campus-msot/core/dal";
import { getAdminEvent } from "@campus-msot/core/events";
import { getExportList } from "@campus-msot/core/exports";
import { getImportJob } from "@campus-msot/core/imports";
import { getAdminOpportunity, getStudentOpportunity } from "@campus-msot/core/opportunities";
import { getOssDetail } from "@campus-msot/core/oss";
import { getWorkItem } from "@campus-msot/core/work";

import { ACTION_PROBES } from "./action-probes";
import { AUTHZ_MATRIX } from "./authz.matrix";
import { probeDeps, type ProbeContext, type Tx } from "./hq-probes";
import { insertProbeImportJob } from "./import-probes";

import type * as Authz from "@campus-msot/core/authz";

import { GET as health } from "@/app/api/health/route";
import { handleAuthRequest } from "@/lib/api-auth";
import { handleReadiness as ready } from "@/lib/api-ready";

interface CapturedAction {
  readonly schema: z.ZodType;
  readonly invoke: (input: unknown, deps?: ActionRuntimeDeps) => Promise<unknown>;
}
interface SecurityInstrumentation {
  readonly actions: Map<string, CapturedAction>;
  target: string | null;
  input: unknown;
  readonly routes: Map<string, (request: Request, deps?: RouteHandlerDeps) => Promise<Response>>;
  readonly stop: Error;
}
const instrumentation = vi.hoisted((): SecurityInstrumentation => ({
  actions: new Map<string, CapturedAction>(),
  target: null as string | null,
  input: undefined,
  routes: new Map<string, (request: Request, deps?: RouteHandlerDeps) => Promise<Response>>(),
  stop: new Error("test input captured"),
}));

vi.mock("@campus-msot/core/authz", async (importOriginal) => {
  const original = await importOriginal<typeof Authz>();
  const instrumentedAction: typeof original.action = (config, inputSchema, handler, defaults) => {
    const invoke = original.action(config, inputSchema, handler, defaults);
    instrumentation.actions.set(config.key, { schema: inputSchema, invoke });
    return (input, deps) => {
      if (instrumentation.target === config.key) {
        instrumentation.input = input;
        throw instrumentation.stop;
      }
      return invoke(input, deps);
    };
  };
  const instrumentedRoute: typeof original.routeHandler = (
    config,
    inputSchema,
    handler,
    defaults,
  ) => {
    const invoke = original.routeHandler(config, inputSchema, handler, defaults);
    instrumentation.routes.set(config.key, invoke);
    return invoke;
  };
  return { ...original, action: instrumentedAction, routeHandler: instrumentedRoute };
});

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? files(path) : entry.name.endsWith(".ts") ? [path] : [];
  });
}

beforeAll(async () => {
  const root = resolve(import.meta.dirname, "../../src");
  for (const file of [
    ...files(join(root, "lib")).filter((path) => path.endsWith("actions.ts")),
    ...files(join(root, "app/api")).filter((path) => path.endsWith("route.ts")),
  ])
    await import(pathToFileURL(file).href);
});

interface InputField {
  readonly path: string;
  readonly uuid: boolean;
  readonly format?: string;
}
function inputFields(inputSchema: z.ZodType): InputField[] {
  const json: unknown = z.toJSONSchema(inputSchema, { io: "input", unrepresentable: "any" });
  const found = new Map<string, InputField>();
  function visit(node: unknown, path: string): void {
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    const value = node as Record<string, unknown>;
    if (value.type === "string")
      found.set(path, {
        path,
        uuid: value.format === "uuid",
        ...(typeof value.format === "string" ? { format: value.format } : {}),
      });
    if (value.properties && typeof value.properties === "object")
      for (const [key, child] of Object.entries(value.properties as Record<string, unknown>))
        visit(child, path ? `${path}.${key}` : key);
    for (const key of ["anyOf", "oneOf", "allOf"])
      if (Array.isArray(value[key]))
        for (const child of value[key] as readonly unknown[]) visit(child, path);
    if (value.items) visit(value.items, `${path}.*`);
  }
  visit(json, "");
  return [...found.values()];
}

const MANUAL_AUTH = [
  "auth.login",
  "auth.logout",
  "auth.forgot_password",
  "auth.reset_password",
  "auth.set_password",
  "auth.mfa_enable",
  "auth.mfa_verify_setup",
  "auth.mfa_verify_login",
  "auth.reauth",
];
const ACTORS = ["stuG1", "stuG2", "stuG3", "stuJ1", "caG", "presG", "caJ", "sa"] as const;
const SELF_RESOURCES = new Set([
  "auth.session_revoke",
  "notification.read",
  "work.submit",
  "work.withdraw",
  "work.delete",
  "work.edit",
]);
/**
 * Open to students on every campus by design (votes, reviews and reports on any campus's product),
 * so a campus J student acting on a campus G product is an authorized control, not an IDOR.
 */
const CROSS_CAMPUS_ACTIONS = new Set(["product.vote", "product.review_save", "product.report"]);
class CaseRollback extends Error {}

async function isolated(tx: Tx, run: (sp: Tx) => Promise<void>): Promise<void> {
  try {
    await tx.transaction(async (sp) => {
      await run(sp);
      throw new CaseRollback();
    });
  } catch (error) {
    if (!(error instanceof CaseRollback)) throw error;
  }
}

function atPath(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((current, key) => {
    if (key === "*") {
      const items: readonly unknown[] = Array.isArray(current) ? current : [];
      return items[0];
    }
    return current && typeof current === "object"
      ? (current as Record<string, unknown>)[key]
      : undefined;
  }, value);
}

function tamperAt(
  input: Record<string, unknown>,
  path: string,
  value: string,
): Record<string, unknown> {
  const parts = path.split(".");
  function change(node: unknown, index: number): unknown {
    const key = parts[index];
    if (!key) return node;
    if (key === "*")
      return Array.isArray(node)
        ? node.map((item: unknown, i: number) => (i === 0 ? change(item, index + 1) : item))
        : [change({}, index + 1)];
    const record =
      node && typeof node === "object" && !Array.isArray(node)
        ? (node as Record<string, unknown>)
        : {};
    if (index === parts.length - 1) return tamper.body(record, { extra: { [key]: value } });
    return { ...record, [key]: change(record[key], index + 1) };
  }
  return change(input, 0) as Record<string, unknown>;
}

async function expectAuditedDenial(
  key: string,
  input: unknown,
  context: ProbeContext,
): Promise<void> {
  const entry = instrumentation.actions.get(key);
  if (!entry) throw new Error(`Uninstrumented action: ${key}`);
  expect(entry.schema.safeParse(input).success, `${key}: tampered input remains schema-valid`).toBe(
    true,
  );
  const requestId = randomUUID();
  try {
    await entry.invoke(input, {
      ...probeDeps(context),
      requestId,
      withTransaction: (fn) => context.tx.transaction(fn),
    });
    throw new Error(`IDOR accepted: ${key}`);
  } catch (error) {
    expect(
      error instanceof ForbiddenError || error instanceof NotFoundError,
      `${key}: ${String(error)}`,
    ).toBe(true);
  }
  const rows = await context.tx
    .select()
    .from(schema.auditLog)
    .where(
      and(eq(schema.auditLog.action, "authz.denied"), eq(schema.auditLog.requestId, requestId)),
    );
  expect(
    rows.some(
      (row) =>
        row.actorUserId === context.viewer.userId &&
        (row.meta as Record<string, unknown>)?.actionKey === key,
    ),
    `${key}: persisted denial audit`,
  ).toBe(true);
}

function assertKeys(
  value: unknown,
  keys: readonly string[],
): asserts value is Record<string, unknown> {
  expect(value !== null && typeof value === "object" && !Array.isArray(value)).toBe(true);
  expect(
    Object.keys(value as Record<string, unknown>).filter((key) => !keys.includes(key)),
  ).toEqual([]);
}

function projectedRows(value: unknown, entity: Parameters<typeof allowedKeysFor>[0]): void {
  expect(Array.isArray(value)).toBe(true);
  for (const row of value as unknown[]) assertKeys(row, allowedKeysFor(entity, "self"));
}

function ownPayload(value: unknown): void {
  assertKeys(value, [
    "version",
    "generatedAt",
    "profile",
    "links",
    "work",
    "metrics",
    "readiness",
    "academics",
  ]);
  assertKeys(value.profile, [
    ...allowedKeysFor("student", "self"),
    ...allowedKeysFor("student_profile", "self"),
  ]);
  projectedRows(value.links, "external_account");
  assertKeys(value.work, [
    "items",
    "projects",
    "achievements",
    "certificates",
    "hackathons",
    "openSource",
    "reviews",
  ]);
  for (const [key, entity] of [
    ["items", "work_item"],
    ["projects", "project"],
    ["achievements", "achievement"],
    ["certificates", "certificate"],
    ["hackathons", "hackathon_entry"],
    ["openSource", "oss_evidence"],
    ["reviews", "work_review"],
  ] as const)
    projectedRows(value.work[key], entity);
  assertKeys(value.metrics, [
    "coding",
    "codingHistory",
    "openSource",
    "github",
    "manualSubmissions",
    "sync",
  ]);
  for (const [key, entity] of [
    ["coding", "coding_metrics_current"],
    ["codingHistory", "coding_metrics_history"],
    ["openSource", "oss_metrics_current"],
    ["github", "github_activity_current"],
    ["manualSubmissions", "manual_stat_submission"],
    ["sync", "platform_sync_state"],
  ] as const)
    projectedRows(value.metrics[key], entity);
  assertKeys(value.readiness, ["current", "snapshots"]);
  projectedRows(value.readiness.current, "readiness_score_current");
  projectedRows(value.readiness.snapshots, "readiness_snapshot_row");
  assertKeys(value.academics, ["record"]);
  if (value.academics.record !== null) {
    assertKeys(value.academics.record, ["semesters"]);
    for (const row of (value.academics.record.semesters ?? []) as unknown[])
      assertKeys(row, ["semesterNo", "sgpa", "publishedOn"]);
  }
}

const READ_PATHS: Readonly<Record<string, string>> = {
  "api.me.get": "/api/v1/me",
  "api.exports.options": "/api/v1/exports/students/options",
  "api.exports.notices": "/api/v1/exports/notifications",
  "api.exports.status": "/api/v1/exports/status/ID",
  "api.exports.download": "/api/v1/exports/download/ID",
  "api.exports.csv": "/api/v1/exports/students.csv",
  "api.imports.report": "/api/v1/imports/ID/report",
};

const ROUTE_IDENTIFIERS: Readonly<Record<string, string>> = {
  "api.exports.options": "Registered list selector; query campusId is scope checked",
  "api.exports.pdf": "Registered list selector; query campusId is scope checked",
  "api.exports.csv": "Registered list selector; query campusId is scope checked",
  "api.exports.status": "Requester-owned export ID",
  "api.exports.download": "Requester-owned export ID",
  "api.imports.report": "Campus-scoped import ID",
  "route.admin.student_detail": "student",
  "route.hq.student_detail": "student",
  "route.admin.import_job": "import",
  "route.hq.import_job": "import",
  "route.admin.events_detail": "event",
  "route.hq.events_detail": "event",
  "route.admin.clubs_detail": "club",
  "route.hq.clubs_detail": "club",
  "route.app.club_detail": "memberClub",
  "route.admin.opportunities_detail": "opportunity",
  "route.hq.opportunities_detail": "opportunity",
  "route.app.opportunities_item": "studentOpportunity",
  "route.app.work.detail": "work",
  "route.app.student_profile": "profile",
  "route.app.student_profile_modal": "profile",
  "route.app.oss_detail": "oss",
  "route.admin.oss_detail": "oss",
  "route.hq.oss_detail": "oss",
  "route.hq.campus": "campus",
  "route.public.blog_detail": "Public blog slug; only published posts render, unknown slugs 404",
  "route.public.blog_edit": "Author-only blog edit route; redirects non-authors to /blogs/[slug]",
  "route.public.campus_blog_detail":
    "Public campus president blog slug; only active campuses render, unknown slugs 404",
  "api.blogs.item":
    "Blog post ID or slug; public GET by slug, author-only PATCH, admin-only DELETE",
  "route.admin.blogs_detail": "Blog ID; loaded only within the manager's own campus, else 404",
  "route.admin.meetings_detail":
    "Presidents' meeting ID; every campus manager reads it, only the adding campus edits it",
  "route.app.product_detail":
    "Product slug; every member reads published products, hidden ones only owner/president/HQ",
  "route.app.product_edit": "Product slug; the edit page renders only for the owning student",
  "route.admin.product_detail":
    "Product ID; every president reads it, only the owner's campus president sees edit controls",
  "route.hq.product_detail": "Product slug; HQ reads every product, read-only",
  "route.public.practice_category": "Public practice category slug; unknown slugs return 404",
  "route.public.practice_topic": "Public practice category/topic slugs; unknown slugs return 404",
  "route.public.campus": "Public allowlisted campus slug; crawler covers real and missing slugs",
  "route.public.event_detail":
    "Public allowlisted event slug; crawler checks public visibility and speaker consent",
  "route.app.opportunities_category": "Validated category enum, not a record identifier",
  "route.admin.rankings": "Validated platform enum, not a record identifier",
  "route.hq.rankings": "Validated platform enum, not a record identifier",
  "route.app.programming_platform": "Validated platform enum, not a record identifier",
  "route.hq.report": "Validated report-key enum; report scope/filters covered by matrix",
  "route.admin.report": "Validated report-key enum; report scope/filters covered by matrix",
  "route.app.modal_dismiss": "Catch-all modal dismissal; no record read, member gate applies",
  "route.api.auth":
    "Better Auth credential/session namespace; disabled endpoints and signed cookies tested",
};

async function capture(key: string, context: ProbeContext): Promise<Record<string, unknown>> {
  const probe = ACTION_PROBES[key];
  if (!probe) throw new Error(`Missing action probe: ${key}`);
  instrumentation.target = key;
  instrumentation.input = undefined;
  try {
    await probe(context);
  } catch (error) {
    if (error !== instrumentation.stop) throw error;
  } finally {
    instrumentation.target = null;
  }
  const input = instrumentation.input;
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error(`No captured input: ${key}`);
  return input as Record<string, unknown>;
}

describe("Phase 24 security inventory", () => {
  it("IDOR: HTTP path and query tampering denies every protected export/import selector with an audit row", () =>
    withAuthzRollback(async (tx) => {
      const world = await seedAuthzFixtures(tx);
      const owner = world.fixtures.caG;
      const [job] = await tx
        .insert(schema.exportJob)
        .values({
          requestedBy: owner.userId!,
          listKey: "students",
          filters: {},
          scope: { audience: "campus_admin_staff", campusIds: [world.campuses.G.id] },
          columns: ["fullName"],
          rowCount: 1,
          containsSensitive: false,
          status: "ready",
          file: Buffer.from("%PDF-DEMO"),
          expiresAt: new Date(Date.now() + 86400000),
        })
        .returning({ id: schema.exportJob.id });
      if (!job) throw new Error("Missing export.");
      const importJob = await insertProbeImportJob(tx, world, world.campuses.G.id, "applied");
      const cases: string[] = [];
      for (const actor of ACTORS) {
        for (const key of [
          "api.exports.status",
          "api.exports.download",
          "api.imports.report",
        ] as const) {
          if (actor === "caG" || (key === "api.imports.report" && ["presG", "sa"].includes(actor)))
            continue;
          await isolated(tx, async (sp) => {
            const requestId = randomUUID();
            const id = key === "api.imports.report" ? importJob.id : job.id;
            const placeholder = randomUUID();
            const original = new Request(
              `${world.baseURL}${READ_PATHS[key]!.replace("ID", placeholder)}`,
              { headers: { "x-request-id": requestId } },
            );
            const request = await tamper.request(original, {
              pathReplacements: [{ from: placeholder, to: id }],
              setQuery: false,
              setBody: false,
            });
            const response = await instrumentation.routes.get(key)!(request, {
              db: sp,
              getViewer: () => Promise.resolve(world.fixtures[actor].viewer),
              withTransaction: (fn) => sp.transaction(fn),
            });
            expect([403, 404], `${key}:${actor}`).toContain(response.status);
            const audits = await sp
              .select()
              .from(schema.auditLog)
              .where(
                and(
                  eq(schema.auditLog.action, "authz.denied"),
                  eq(schema.auditLog.requestId, requestId),
                ),
              );
            expect(
              audits.some((row) => (row.meta as Record<string, unknown>)?.actionKey === key),
            ).toBe(true);
            cases.push(`${key}:${actor}:path`);
          });
        }
      }
      for (const key of ["api.exports.csv", "api.exports.options", "api.exports.pdf"] as const) {
        for (const actor of ["caG", "presG"] as const) {
          await isolated(tx, async (sp) => {
            const requestId = randomUUID();
            const path =
              key === "api.exports.pdf" ? "/api/v1/exports/students/pdf" : READ_PATHS[key]!;
            const url = tamper.query(`${world.baseURL}${path}`, { campusId: world.campuses.J.id });
            const request = new Request(url, {
              headers: {
                "x-request-id": requestId,
                origin: world.baseURL,
                "content-type": "application/json",
              },
              ...(key === "api.exports.pdf"
                ? { method: "POST", body: JSON.stringify({ columns: ["fullName"] }) }
                : {}),
            });
            const response = await instrumentation.routes.get(key)!(request, {
              db: sp,
              getViewer: () => Promise.resolve(world.fixtures[actor].viewer),
              withTransaction: (fn) => sp.transaction(fn),
            });
            expect(response.status).toBe(403);
            const audits = await sp
              .select()
              .from(schema.auditLog)
              .where(
                and(
                  eq(schema.auditLog.action, "authz.denied"),
                  eq(schema.auditLog.requestId, requestId),
                ),
              );
            expect(audits.length).toBeGreaterThan(0);
            cases.push(`${key}:${actor}:query`);
          });
        }
      }
      writeFileSync("/tmp/p24-idor-http.json", JSON.stringify({ cases }, null, 2));
    }));
  it("IDOR: every private resource route uses its real scoped reader and persists a denial for foreign IDs/slugs/handles", () =>
    withAuthzRollback(async (tx) => {
      const world = await seedAuthzFixtures(tx);
      const actor = world.fixtures.caG.viewer;
      const member = world.fixtures.stuG1.viewer;
      const targetStudent = world.fixtures.stuJ1.studentId!;
      const creator = world.fixtures.sa.userId!;
      const [profile] = await tx
        .select({ slug: schema.studentProfile.profileSlug })
        .from(schema.studentProfile)
        .where(eq(schema.studentProfile.studentId, targetStudent));
      if (!profile) throw new Error("Missing peer profile.");
      const [event] = await tx
        .insert(schema.event)
        .values({
          campusId: world.campuses.J.id,
          slug: `demo-idor-${randomUUID()}`,
          title: "DEMO foreign event",
          descriptionMd: "DEMO",
          category: "webinar",
          visibility: "members",
          startsAt: new Date(),
          endsAt: new Date(),
          registrationUrl: "https://example.test",
          createdBy: creator,
          updatedBy: creator,
        })
        .returning();
      const [club] = await tx
        .insert(schema.club)
        .values({
          campusId: world.campuses.J.id,
          slug: `demo-idor-${randomUUID()}`,
          name: "DEMO foreign club",
          category: "technical",
          description: "DEMO",
          createdBy: creator,
          updatedBy: creator,
        })
        .returning();
      const [opportunity] = await tx
        .insert(schema.opportunity)
        .values({
          category: "hackathon",
          title: "DEMO foreign opportunity",
          organiser: "DEMO",
          descriptionMd: "DEMO",
          applyUrl: "https://example.test",
          deadlineTz: "Asia/Kolkata",
          ownerScope: "campus",
          ownerCampusId: world.campuses.J.id,
          publishStatus: "published",
          createdBy: creator,
          updatedBy: creator,
        })
        .returning();
      const [work] = await tx
        .insert(schema.workItem)
        .values({
          campusId: world.campuses.J.id,
          studentId: targetStudent,
          kind: "project",
          title: "DEMO foreign draft",
          status: "draft",
        })
        .returning();
      if (!event || !club || !opportunity || !work) throw new Error("Missing route fixtures.");
      await tx
        .insert(schema.opportunityTargetCampus)
        .values({ opportunityId: opportunity.id, campusId: world.campuses.J.id });
      await tx.insert(schema.project).values({
        workItemId: work.id,
        shortDesc: "DEMO",
        longDesc: "DEMO",
        category: "personal",
        role: "DEMO",
        techTags: [],
        liveUrl: "https://example.test",
      });
      const job = await insertProbeImportJob(tx, world, world.campuses.J.id, "applied");
      type Reader = (sp: Tx, id: string) => Promise<unknown>;
      const readers: Readonly<Record<string, { id: string; read: Reader }>> = {
        student: {
          id: targetStudent,
          read: async (sp, id) =>
            getStudentDetail(await scopeFor(actor, "students", "read", { db: sp }), id, sp),
        },
        import: {
          id: job.id,
          read: async (sp, id) =>
            getImportJob(await scopeFor(actor, "imports", "read", { db: sp }), id, sp),
        },
        event: {
          id: event.id,
          read: async (sp, id) =>
            getAdminEvent(await scopeFor(actor, "events_clubs", "read", { db: sp }), id, sp),
        },
        club: {
          id: club.id,
          read: async (sp, id) =>
            getAdminClub(await scopeFor(actor, "events_clubs", "read", { db: sp }), id, sp),
        },
        memberClub: {
          id: club.slug,
          read: async (sp, id) =>
            getMemberClubBySlug(
              member,
              await scopeFor(member, "events_clubs", "read", { db: sp }),
              id,
              sp,
            ),
        },
        opportunity: {
          id: opportunity.id,
          read: async (sp, id) =>
            getAdminOpportunity(await scopeFor(actor, "opportunities", "read", { db: sp }), id, sp),
        },
        studentOpportunity: {
          id: opportunity.id,
          read: async (sp, id) =>
            getStudentOpportunity(
              member,
              await scopeFor(member, "opportunities", "read", { db: sp }),
              id,
              sp,
            ),
        },
        work: {
          id: work.id,
          read: async (sp, id) =>
            getWorkItem(await scopeFor(member, "profile", "read", { db: sp }), id, sp),
        },
        profile: {
          id: profile.slug,
          read: async (sp, id) =>
            getStudentMemberProfile(
              await scopeFor(member, "directory", "read", {
                db: sp,
                settings: { "directory.crossCampus": false },
              }),
              id,
              sp,
            ),
        },
        oss: {
          id: targetStudent,
          read: async (sp, id) =>
            getOssDetail(await scopeFor(member, "open_source", "read", { db: sp }), id, sp),
        },
        campus: {
          id: world.campuses.J.slug,
          read: async (sp, id) =>
            getHqCampusBySlug(await scopeFor(actor, "tenancy", "read", { db: sp }), id, sp),
        },
      };
      const cases: string[] = [];
      for (const route of ROUTE_MANIFEST) {
        const check = ROUTE_IDENTIFIERS[route.key];
        const reader = check ? readers[check] : undefined;
        if (!reader) continue;
        await isolated(tx, async (sp) => {
          const pattern = route.pattern.replace(/\[[^\]]+\]/, "own-record");
          const path = tamper.path(pattern, {
            replacements: [{ from: "own-record", to: reader.id }],
          });
          expect(path).not.toBe(pattern);
          try {
            const result = await reader.read(sp, reader.id);
            expect(result, route.key).toBeNull();
          } catch (error) {
            expect(
              error instanceof ForbiddenError || error instanceof NotFoundError,
              `${route.key}: ${String(error)}`,
            ).toBe(true);
          }
          const audits = await sp
            .select()
            .from(schema.auditLog)
            .where(
              and(
                eq(schema.auditLog.action, "authz.denied"),
                eq(schema.auditLog.entityId, reader.id),
              ),
            );
          expect(audits.length, `${route.key}: persisted read denial`).toBeGreaterThan(0);
          cases.push(route.key);
        });
      }
      expect(cases.length).toBeGreaterThanOrEqual(19);
      writeFileSync("/tmp/p24-idor-reads.json", JSON.stringify({ cases }, null, 2));
    }));
  it("classifies every dynamic route, so a new ID-bearing route cannot silently bypass IDOR coverage", () => {
    const dynamic = ROUTE_MANIFEST.filter((route) => route.pattern.includes("["));
    expect(dynamic.map((route) => route.key).sort()).toEqual(Object.keys(ROUTE_IDENTIFIERS).sort());
    writeFileSync(
      "/tmp/p24-idor-route-inventory.json",
      JSON.stringify(
        dynamic.map((route) => ({
          key: route.key,
          pattern: route.pattern,
          check: ROUTE_IDENTIFIERS[route.key],
        })),
        null,
        2,
      ),
    );
  });

  it("checks payload allowlists on every read endpoint for all nine actors, including nested own data and CSV/PDF audiences", () =>
    withAuthzRollback(async (tx) => {
      const world = await seedAuthzFixtures(tx);
      const owner = world.fixtures.caG;
      const scope = await scopeFor(owner.viewer, "students", "read", { db: tx });
      const [job] = await tx
        .insert(schema.exportJob)
        .values({
          requestedBy: owner.userId!,
          listKey: "students",
          filters: {},
          scope: { audience: scope.audience, campusIds: [...scope.campusIds] },
          columns: ["fullName"],
          rowCount: 2001,
          containsSensitive: false,
          status: "ready",
          file: Buffer.from("%PDF-DEMO"),
          expiresAt: new Date(Date.now() + 86400000),
        })
        .returning({ id: schema.exportJob.id });
      if (!job) throw new Error("Missing payload export fixture.");
      const importJob = await insertProbeImportJob(tx, world, world.campuses.G.id, "applied");
      const covered = new Set([
        ...Object.keys(READ_PATHS),
        "api.exports.own",
        "api.exports.pdf",
        "api.github.callback",
      ]);
      expect([...instrumentation.routes.keys()].filter((key) => !covered.has(key))).toEqual([]);
      const cases: string[] = [];
      for (const [actor, fixture] of Object.entries(world.fixtures)) {
        const readyPayload: unknown = await (
          await ready(new Request(`${world.baseURL}/api/ready`), () => tx.execute(sql`SELECT 1`))
        ).json();
        assertKeys(readyPayload, ["status"]);
        const healthPayload: unknown = await health().json();
        assertKeys(healthPayload, ["status", "version", "time"]);
        const authResponse = await handleAuthRequest(
          new Request(`${world.baseURL}/api/auth/get-session`, { headers: fixture.headers }),
          world.auth,
        );
        const authPayload: unknown = await authResponse.json();
        if (fixture.viewer.authenticated) {
          assertKeys(authPayload, ["user", "session"]);
          assertKeys(authPayload.user, [
            "id",
            "name",
            "email",
            "emailVerified",
            "image",
            "createdAt",
            "updatedAt",
            "status",
            "twoFactorEnabled",
          ]);
          assertKeys(authPayload.session, [
            "id",
            "userId",
            "expiresAt",
            "createdAt",
            "updatedAt",
            "lastActiveAt",
            "reauthAt",
          ]);
        } else expect(authPayload).toBeNull();
        cases.push(
          `route.api.ready:${actor}`,
          `route.api.health:${actor}`,
          `route.api.auth:${actor}`,
        );
        for (const [key, handler] of instrumentation.routes) {
          if (["api.exports.pdf", "api.github.callback"].includes(key)) continue;
          const path = key === "api.exports.own" ? "/api/v1/me/export" : READ_PATHS[key];
          if (!path) throw new Error(`Read endpoint lacks allowlist: ${key}`);
          const target = key === "api.imports.report" ? importJob.id : job.id;
          const request = new Request(
            `${world.baseURL}${path.replace("ID", target)}`,
            key === "api.exports.own"
              ? {
                  method: "POST",
                  headers: { origin: world.baseURL, "content-type": "application/json" },
                  body: JSON.stringify({ format: "json" }),
                }
              : undefined,
          );
          const response = await handler(request, {
            db: tx,
            expectedOrigin: world.baseURL,
            getViewer: () => Promise.resolve(fixture.viewer),
            withTransaction: (fn) => tx.transaction(fn),
          });
          cases.push(`${key}:${actor}:${response.status}`);
          const body = await response.text();
          if (!fixture.viewer.authenticated) {
            expect(response.status).toBe(401);
            expect(body).toBe("");
            continue;
          }
          if (response.status >= 400) {
            expect([403, 404]).toContain(response.status);
            const error: unknown = JSON.parse(body);
            assertKeys(error, ["error"]);
            assertKeys(error.error, ["code", "message", "maxAgeMin"]);
            continue;
          }
          if (key === "api.exports.download") {
            expect(body.startsWith("%PDF-")).toBe(true);
            continue;
          }
          if (key === "api.exports.csv" || key === "api.imports.report") {
            const headers = body
              .replace(/^\uFEFF/, "")
              .split(/\r?\n/)[0]!
              .split(",");
            if (key === "api.imports.report")
              expect(headers).toEqual([
                "row_no",
                "roll_no",
                "planned_action",
                "outcome",
                "changes",
                "errors",
                "activation_email",
              ]);
            else
              expect(headers).toEqual(
                getExportList("students")!
                  .exportColumns(fixture.audience)
                  .map((column) => column.key),
              );
            continue;
          }
          const value: unknown = JSON.parse(body);
          if (key === "api.exports.own") {
            ownPayload(value);
            for (const other of Object.values(world.fixtures))
              if (other.studentId && other.studentId !== fixture.studentId)
                expect(body).not.toContain(other.studentId);
          } else if (key === "api.me.get") {
            assertKeys(value, ["userId", "email", "grants", "student"]);
            for (const grant of value.grants as unknown[])
              assertKeys(grant, ["role", "campusId", "title"]);
            if (value.student !== null)
              assertKeys(value.student, ["id", "campusId", "status", "profileComplete"]);
          } else if (key === "api.exports.options") {
            assertKeys(value, ["listKey", "formats", "columns"]);
            for (const column of value.columns as unknown[])
              assertKeys(column, ["key", "header", "sensitive"]);
          } else if (key === "api.exports.notices") {
            assertKeys(value, ["notices"]);
            for (const notice of value.notices as unknown[])
              assertKeys(notice, ["id", "title", "href"]);
          } else if (key === "api.exports.status")
            assertKeys(value, ["id", "status", "rowCount", "expiresAt", "downloadUrl"]);
          else throw new Error(`Missing payload assertion: ${key}`);
        }
      }
      writeFileSync(
        "/tmp/p24-read-payloads.json",
        JSON.stringify(
          {
            cases,
            endpoints: [
              ...Object.keys(READ_PATHS),
              "api.exports.own",
              "route.api.ready",
              "route.api.health",
              "route.api.auth",
            ],
            actors: Object.keys(world.fixtures),
          },
          null,
          2,
        ),
      );
    }));
  it("inventories the real schemas of all registered actions", () => {
    const actions = getRegisteredActions().filter(
      (entry) => entry.kind === "action" && !entry.key.startsWith("test."),
    );
    const missing = actions
      .filter((entry) => !instrumentation.actions.has(entry.key))
      .map((entry) => entry.key);
    expect(missing.sort()).toEqual([...MANUAL_AUTH].sort());
    writeFileSync(
      "/tmp/p24-security-inputs.json",
      JSON.stringify(
        actions.map((action) => ({
          ...action,
          fields: instrumentation.actions.has(action.key)
            ? inputFields(instrumentation.actions.get(action.key)!.schema)
            : [],
          probe: Boolean(ACTION_PROBES[action.key]),
        })),
        null,
        2,
      ),
    );
  });

  it(
    "IDOR: tampers every UUID-bearing action across denied roles and foreign owners, and verifies persisted denial audits",
    () =>
      withAuthzRollback(async (tx) => {
        const world = await seedAuthzFixtures(tx);
        const report: { key: string; selectors: string[]; denied: string[]; controls: string[] }[] =
          [];
        for (const [key, operation] of instrumentation.actions) {
          const fields = inputFields(operation.schema).filter((field) => field.uuid);
          if (!fields.length) continue;
          const row = AUTHZ_MATRIX.find((item) => item.key === key);
          if (!row) throw new Error(`Unclassified action: ${key}`);
          const owner = (["caG", "stuG1", "sa", "presG"] as const).find(
            (actor) => row.outcomes[actor] === "allow",
          );
          if (!owner) throw new Error(`Missing authorized control: ${key}`);
          const record = {
            key,
            selectors: fields.map((field) => field.path),
            denied: [] as string[],
            controls: [] as string[],
          };
          await isolated(tx, async (setup) => {
            const original = await capture(key, {
              tx: setup,
              fixtures: world,
              viewer: world.fixtures[owner].viewer,
            });
            if (key === "work.create") {
              const [foreign] = await setup
                .insert(schema.workItem)
                .values({
                  studentId: world.fixtures.stuJ1.studentId!,
                  campusId: world.campuses.J.id,
                  kind: "project",
                  title: "DEMO foreign project",
                  status: "verified",
                })
                .returning({ id: schema.workItem.id });
              if (!foreign) throw new Error("Missing foreign project.");
              const body = {
                kind: "hackathon",
                title: "DEMO tamper",
                details: {
                  eventName: "DEMO",
                  organiser: "DEMO",
                  level: "college",
                  result: "participant",
                  eventDate: "2026-11-30",
                  proofUrl: "https://example.test/proof",
                  projectWorkItemId: randomUUID(),
                },
              };
              await isolated(setup, async (sp) =>
                expectAuditedDenial(key, tamperAt(body, "details.projectWorkItemId", foreign.id), {
                  tx: sp,
                  fixtures: world,
                  viewer: world.fixtures.stuG1.viewer,
                }),
              );
              record.denied.push("stuG1:foreign linked project");
            } else {
              const selector =
                fields.find((field) => typeof atPath(original, field.path) === "string") ??
                fields.find((field) => field.path === "campusId") ??
                fields[0];
              if (!selector) throw new Error(`Missing selector: ${key}`);
              for (const actor of ACTORS) {
                const viewer = world.fixtures[actor].viewer;
                if (row.outcomes[actor] !== "allow") {
                  await isolated(setup, async (sp) =>
                    expectAuditedDenial(key, tamperAt(original, selector.path, randomUUID()), {
                      tx: sp,
                      fixtures: world,
                      viewer,
                    }),
                  );
                  record.denied.push(`${actor}:role/body`);
                } else if (
                  (actor === "caJ" && owner !== "sa") ||
                  (actor === "stuJ1" && owner !== "sa") ||
                  (SELF_RESOURCES.has(key) && actor !== owner)
                ) {
                  const sameCampusMember =
                    !SELF_RESOURCES.has(key) &&
                    !CROSS_CAMPUS_ACTIONS.has(key) &&
                    actor === "stuJ1" &&
                    owner === "stuG1";
                  if (actor === "caJ" || SELF_RESOURCES.has(key) || sameCampusMember) {
                    const target = atPath(original, selector.path);
                    const replacement = typeof target === "string" ? target : world.campuses.G.id;
                    await isolated(setup, async (sp) => {
                      const own = await capture(key, { tx: sp, fixtures: world, viewer });
                      await expectAuditedDenial(key, tamperAt(own, selector.path, replacement), {
                        tx: sp,
                        fixtures: world,
                        viewer,
                      });
                    });
                    record.denied.push(`${actor}:foreign/body`);
                  }
                } else record.controls.push(`${actor}:authorized global or shared scope (matrix)`);
              }
            }
          });
          expect(record.denied.length, `${key}: no negative case`).toBeGreaterThan(0);
          report.push(record);
        }
        expect(report.length).toBeGreaterThan(60);
        writeFileSync("/tmp/p24-idor-actions.json", JSON.stringify(report, null, 2));
      }),
    120_000,
  );
});
