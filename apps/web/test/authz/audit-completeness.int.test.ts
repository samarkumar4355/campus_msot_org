import { randomUUID } from "node:crypto";
import { readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { and, eq } from "drizzle-orm";
import { beforeAll, expect, it, vi } from "vitest";

import { getRegisteredActions, type RouteHandlerDeps, type Viewer } from "@campus-msot/core/authz";
import {
  AUTHZ_FIXTURE_PASSWORD,
  schema,
  seedAuthzFixtures,
  withAuthzRollback,
} from "@campus-msot/core/authz/testing";

import { ACTION_PROBES } from "./action-probes";
import { AUTHZ_MATRIX } from "./authz.matrix";
import { probeDeps, type Probe, type Tx } from "./hq-probes";
import { insertProbeImportJob } from "./import-probes";

import type * as AuthRuntime from "@campus-msot/core/auth";
import type * as Authz from "@campus-msot/core/authz";
import type * as Storage from "@campus-msot/core/storage";

import { changePasswordAction, revokeAllSessionsAction } from "@/lib/settings-actions";

interface Instrumentation {
  auth: AuthRuntime.Auth | null;
  key: string | null;
  requestId: string;
  readonly routes: Map<string, (request: Request, deps?: RouteHandlerDeps) => Promise<Response>>;
}
const instrumentation = vi.hoisted((): Instrumentation => ({
  auth: null,
  key: null,
  requestId: "",
  routes: new Map(),
}));
vi.mock("@campus-msot/core/auth", async (importOriginal) => {
  const original = await importOriginal<typeof AuthRuntime>();
  return { ...original, getAuth: () => instrumentation.auth ?? original.getAuth() };
});
// Product image uploads reach Supabase Storage; tests run without it, so the upload succeeds here.
vi.mock("@campus-msot/core/storage", async (importOriginal) => {
  const original = await importOriginal<typeof Storage>();
  return { ...original, uploadFile: (_bucket: string, path: string) => Promise.resolve(path) };
});
vi.mock("@campus-msot/core/authz", async (importOriginal) => {
  const original = await importOriginal<typeof Authz>();
  const action: typeof original.action = (config, input, handler, defaults) => {
    const invoke = original.action(config, input, handler, defaults);
    return (value, deps) =>
      invoke(
        value,
        instrumentation.key === config.key
          ? { ...deps, requestId: instrumentation.requestId }
          : deps,
      );
  };
  const routeHandler: typeof original.routeHandler = (config, input, handler, defaults) => {
    const invoke = original.routeHandler(config, input, handler, defaults);
    instrumentation.routes.set(config.key, invoke);
    return invoke;
  };
  return { ...original, action, routeHandler };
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
function actorRoles(viewer: Viewer): string[] {
  if (!viewer.authenticated) throw new Error("Audit success probe must authenticate.");
  return [
    ...viewer.grants.map((grant) =>
      grant.role === "campus_admin" ? `${grant.role}:${grant.title}` : grant.role,
    ),
    ...(viewer.student ? ["student"] : []),
  ];
}

it(
  "AC-OPS-02: every registered audited action/handler writes exactly one matching audit with actor, entity, request and expected fields",
  () =>
    withAuthzRollback(async (tx) => {
      const world = await seedAuthzFixtures(tx);
      instrumentation.auth = world.auth;
      const probes: Readonly<Record<string, Probe>> = {
        ...ACTION_PROBES,
        "auth.sessions_revoke_all": (ctx: Parameters<(typeof ACTION_PROBES)[string]>[0]) =>
          revokeAllSessionsAction({}, probeDeps(ctx)),
        "auth.password_change": (ctx) => {
          const fixture = Object.values(world.fixtures).find(
            (item) => item.userId === ctx.viewer.userId,
          );
          if (!fixture) throw new Error("Missing password-change fixture.");
          return changePasswordAction(
            {
              currentPassword: AUTHZ_FIXTURE_PASSWORD,
              newPassword: "DEMO-changed-password-2026",
              confirmPassword: "DEMO-changed-password-2026",
            },
            { ...probeDeps(ctx), headers: fixture.headers },
          );
        },
      };
      const audited = getRegisteredActions().filter(
        (entry) => entry.audited && !entry.key.startsWith("test."),
      );
      expect(audited.length).toBeGreaterThan(70);
      const results: {
        key: string;
        kind: string;
        action: string;
        entityType: string;
        actor: string;
        fields: string[];
      }[] = [];
      for (const entry of audited) {
        const matrix = AUTHZ_MATRIX.find((row) => row.key === entry.key);
        if (!matrix) throw new Error(`Missing audit matrix row: ${entry.key}`);
        const actor = (["caG", "stuG1", "sa", "presG"] as const).find(
          (id) => matrix.outcomes[id] === "allow",
        );
        if (!actor) throw new Error(`Missing success fixture: ${entry.key}`);
        const viewer = world.fixtures[actor].viewer;
        await isolated(tx, async (sp) => {
          const requestId = randomUUID();
          instrumentation.key = entry.key;
          instrumentation.requestId = requestId;
          try {
            if (entry.kind === "action") {
              const probe = probes[entry.key];
              if (!probe) throw new Error(`Missing executable audit probe: ${entry.key}`);
              await probe({ tx: sp, fixtures: world, viewer });
            } else {
              const routes: Readonly<Record<string, { path: string; body?: object }>> = {
                "api.exports.csv": { path: "/api/v1/exports/students.csv" },
                "api.exports.pdf": {
                  path: "/api/v1/exports/students/pdf",
                  body: { columns: ["fullName"] },
                },
                "api.exports.own": { path: "/api/v1/me/export", body: { format: "json" } },
              };
              const reportJob =
                entry.key === "api.imports.report"
                  ? await insertProbeImportJob(sp, world, world.campuses.G.id, "applied")
                  : null;
              const route = reportJob
                ? { path: `/api/v1/imports/${reportJob.id}/report` }
                : routes[entry.key];
              const invoke = instrumentation.routes.get(entry.key);
              if (!route || !invoke)
                throw new Error(`Missing audited route success probe: ${entry.key}`);
              const response = await invoke(
                new Request(`${world.baseURL}${route.path}`, {
                  method: route.body ? "POST" : "GET",
                  headers: {
                    "x-request-id": requestId,
                    origin: world.baseURL,
                    "content-type": "application/json",
                  },
                  ...(route.body ? { body: JSON.stringify(route.body) } : {}),
                }),
                {
                  ...probeDeps({ tx: sp, fixtures: world, viewer }),
                  expectedOrigin: world.baseURL,
                },
              );
              expect(response.status, entry.key).toBeLessThan(300);
              await response.arrayBuffer();
            }
          } finally {
            instrumentation.key = null;
          }
          const rows = await sp
            .select()
            .from(schema.auditLog)
            .where(
              and(
                eq(schema.auditLog.requestId, requestId),
                eq(schema.auditLog.action, entry.auditAction!),
              ),
            );
          expect(rows, `${entry.key}: exactly one audit row`).toHaveLength(1);
          const row = rows[0]!;
          expect(row, entry.key).toMatchObject({
            action: entry.auditAction,
            entityType: entry.entityType,
            actorUserId: viewer.userId,
            actorRoles: actorRoles(viewer),
            requestId,
          });
          expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
          expect(Number.isFinite(row.at.getTime())).toBe(true);
          expect(row.entityId, `${entry.key}: entity identifier`).toBeTruthy();
          if (["academic", "student"].includes(row.entityType) && !entry.key.startsWith("auth."))
            expect(row.campusId, `${entry.key}: scoped campus`).toBeTruthy();
          if (entry.key.startsWith("api.exports.") || entry.key === "api.imports.report") {
            const meta = row.meta as Record<string, unknown>;
            expect(typeof meta.contains_sensitive).toBe("boolean");
            expect(typeof meta.format).toBe("string");
            expect(typeof meta.list_key).toBe("string");
            expect(typeof meta.row_count).toBe("number");
            expect(Array.isArray(meta.columns)).toBe(true);
            expect(typeof meta.filters).toBe("object");
          }
          results.push({
            key: entry.key,
            kind: entry.kind,
            action: row.action,
            entityType: row.entityType,
            actor,
            fields: Object.keys(row).sort(),
          });
        });
      }
      expect(results.map((row) => row.key).sort()).toEqual(audited.map((row) => row.key).sort());
      writeFileSync(
        "/tmp/p24-audit-completeness.json",
        JSON.stringify(
          { registeredAudited: audited.length, checked: results.length, missing: [], results },
          null,
          2,
        ),
      );
    }),
  120_000,
);
