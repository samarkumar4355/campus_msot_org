import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createMemoryRateLimitStore } from "../ratelimit";
import {
  ANONYMOUS_VIEWER,
  ForbiddenError,
  ProfileIncompleteError,
  UnauthenticatedError,
  ValidationError,
  action,
  getRegisteredAction,
  recordAuthzDenied,
  routeHandler,
  scopeFor,
  type AuthenticatedViewer,
} from "./index";

import type { Executor, Transaction } from "@campus-msot/db";

const CAMPUS_G = "01900000-0000-7000-8000-000000000001";
const CAMPUS_J = "01900000-0000-7000-8000-000000000002";

const caG: AuthenticatedViewer = {
  authenticated: true,
  userId: "user-ca-g",
  email: "ca.g@staff.mirai.test",
  name: "CA G",
  emailVerified: true,
  twoFactorEnabled: false,
  session: {
    id: "sess-ca-g",
    createdAt: new Date("2026-11-27T09:00:00Z"),
    lastActiveAt: new Date("2026-11-27T09:30:00Z"),
    reauthAt: null,
  },
  grants: [{ id: "g-ca", role: "campus_admin", campusId: CAMPUS_G, title: "campus_manager" }],
};

const fakeDb = {} as Executor;
const fakeTx = {} as Transaction;

describe("action() wrapper", () => {
  it("runs getViewer -> strict parse -> policy -> tx -> writeAudit -> revalidateTag in exact order and registers action", async () => {
    const order: string[] = [];
    const writeAudit = vi.fn(() => {
      order.push("writeAudit");
      return Promise.resolve({} as never);
    });
    const revalidateTag = vi.fn((tag: string) => {
      order.push(`revalidate:${tag}`);
    });

    const schema = z.object({ fullName: z.string().min(1) });
    const run = action<
      typeof schema,
      { scope: Awaited<ReturnType<typeof scopeFor>>; viewerId: string | null },
      { id: string; fullName: string }
    >(
      {
        key: "test.students.rename",
        module: "students",
        policy: async (viewer, _input, ctx) => {
          order.push("policy");
          const scope = await ctx.scopeFor("students", "write");
          return { scope, viewerId: viewer.userId };
        },
        audit: {
          action: "student.update",
          entityType: "student",
          entityId: ({ result }) => result.id,
          campusId: () => CAMPUS_G,
          after: ({ input }) => ({ fullName: input.fullName }),
        },
        tags: ({ result }) => [`student:${result.id}`, "students:list"],
      },
      schema,
      ({ input }) => {
        order.push("handler");
        return Promise.resolve({ id: "stu-1", fullName: input.fullName });
      },
      {
        db: fakeDb,
        getViewer: () => {
          order.push("getViewer");
          return Promise.resolve(caG);
        },
        withTransaction: async (fn) => {
          order.push("tx:start");
          const res = await fn(fakeTx);
          order.push("tx:commit");
          return res;
        },
        writeAudit,
        revalidateTag,
      },
    );

    const registered = getRegisteredAction("test.students.rename");
    expect(registered).toMatchObject({
      key: "test.students.rename",
      module: "students",
      audited: true,
      kind: "action",
    });

    const result = await run({ fullName: "Updated Name" });
    expect(result).toEqual({ id: "stu-1", fullName: "Updated Name" });
    expect(order).toEqual([
      "getViewer",
      "policy",
      "tx:start",
      "handler",
      "writeAudit",
      "tx:commit",
      "revalidate:student:stu-1",
      "revalidate:students:list",
    ]);
    expect(writeAudit).toHaveBeenCalledTimes(1);
    expect(revalidateTag).toHaveBeenCalledWith("student:stu-1", "max");
  });

  it("rejects unauthenticated, extra server-only fields, forbidden/DS-1, and skips audit/revalidate on rollback", async () => {
    const schema = z.object({ fullName: z.string().min(1) });
    const recordAuthzDenied = vi.fn(() => Promise.resolve(true));
    const writeAudit = vi.fn(() => Promise.resolve({} as never));
    const revalidateTag = vi.fn();

    const run = action(
      {
        key: "test.students.guarded",
        module: "students",
        policy: async (_viewer, input, ctx) => {
          if (input.fullName === "tamper-campus") {
            return {
              scope: await ctx.scopeFor("students", "write", { requestedCampusId: CAMPUS_J }),
            };
          }
          return { scope: await ctx.scopeFor("students", "write") };
        },
        audit: {
          action: "student.update",
          entityType: "student",
        },
        tags: ["students:list"],
      },
      schema,
      ({ input }) => {
        if (input.fullName === "explode") {
          throw new Error("boom inside tx");
        }
        return Promise.resolve({ ok: true });
      },
      {
        db: fakeDb,
        withTransaction: (fn) => fn(fakeTx),
        writeAudit,
        recordAuthzDenied,
        revalidateTag,
      },
    );

    // 1. Unauthenticated
    await expect(
      run({ fullName: "Ada" }, { getViewer: () => Promise.resolve(ANONYMOUS_VIEWER) }),
    ).rejects.toBeInstanceOf(UnauthenticatedError);
    expect(writeAudit).not.toHaveBeenCalled();

    // 2. Strict schema rejects server-only fields (campusId, role, status)
    await expect(
      run(
        { fullName: "Ada", campusId: CAMPUS_J, role: "super_admin" },
        { getViewer: () => Promise.resolve(caG) },
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(writeAudit).not.toHaveBeenCalled();

    // 3. Forbidden / DS-1 violation records authz.denied
    await expect(
      run({ fullName: "tamper-campus" }, { getViewer: () => Promise.resolve(caG) }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(recordAuthzDenied).toHaveBeenCalledTimes(1);
    expect(writeAudit).not.toHaveBeenCalled();

    // 4. Error in handler rolls back -> no audit written and no tags revalidated
    await expect(
      run({ fullName: "explode" }, { getViewer: () => Promise.resolve(caG) }),
    ).rejects.toThrow("boom inside tx");
    expect(writeAudit).not.toHaveBeenCalled();
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});

describe("routeHandler() wrapper", () => {
  const endpoint = routeHandler(
    {
      key: "test.api.students.update",
      module: "students",
      policy: async (viewer, input: { campusFilter?: string }) => {
        if (input.campusFilter === "incomplete") {
          throw new ProfileIncompleteError();
        }
        const scope = await scopeFor(viewer, "students", "write", {
          ...(input.campusFilter ? { requestedCampusId: input.campusFilter } : {}),
        });
        return { scope };
      },
      audit: {
        action: "student.update",
        entityType: "student",
      },
    },
    z.object({ campusFilter: z.string().optional() }),
    ({ policy }) => Promise.resolve(Response.json({ ok: true, campusIds: policy.scope.campusIds })),
    {
      db: fakeDb,
      expectedOrigin: "https://portal.mirai.test",
      withTransaction: (fn) => fn(fakeTx),
      writeAudit: () => Promise.resolve({} as never),
      recordAuthzDenied: () => Promise.resolve(true),
    },
  );

  it("enforces same-origin Origin/Referer and JSON Content-Type on state-changing requests", async () => {
    // Missing Origin/Referer -> 403
    const noOriginRes = await endpoint(
      new Request("https://portal.mirai.test/api/v1/students", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      { getViewer: () => Promise.resolve(caG) },
    );
    expect(noOriginRes.status).toBe(403);

    // Cross-origin Origin -> 403
    const evilOriginRes = await endpoint(
      new Request("https://portal.mirai.test/api/v1/students", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example",
        },
        body: JSON.stringify({}),
      }),
      { getViewer: () => Promise.resolve(caG) },
    );
    expect(evilOriginRes.status).toBe(403);

    // Non-JSON content-type -> 415
    const nonJsonRes = await endpoint(
      new Request("https://portal.mirai.test/api/v1/students", {
        method: "POST",
        headers: {
          "content-type": "text/plain",
          origin: "https://portal.mirai.test",
        },
        body: "{}",
      }),
      { getViewer: () => Promise.resolve(caG) },
    );
    expect(nonJsonRes.status).toBe(415);

    // Same-origin Referer + JSON -> 200 with private cache/noindex headers
    const okRes = await endpoint(
      new Request("https://portal.mirai.test/api/v1/students", {
        method: "POST",
        headers: {
          "content-type": "application/json; charset=utf-8",
          referer: "https://portal.mirai.test/admin/students",
        },
        body: JSON.stringify({}),
      }),
      { getViewer: () => Promise.resolve(caG) },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(okRes.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])(
    "rejects hostile, null and conflicting Origins for %s before policy execution",
    async (method) => {
      for (const origin of [
        "https://evil.example",
        "null",
        "https://portal.mirai.test.evil.example",
      ]) {
        const response = await endpoint(
          new Request("https://portal.mirai.test/api/v1/students", {
            method,
            headers: {
              origin,
              referer: "https://portal.mirai.test/admin",
              "content-type": "application/json",
            },
            body: "{}",
          }),
          { getViewer: () => Promise.resolve(caG) },
        );
        expect(response.status).toBe(403);
      }
    },
  );

  it("pins production CSRF to configured origin even when the request URL and forwarded host agree with the attacker", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "https://portal.mirai.test");
    try {
      const guarded = routeHandler(
        { key: "test.production-origin", module: "students", policy: () => ({}) },
        z.object({}),
        () => Promise.resolve(Response.json({ ok: true })),
        { db: fakeDb, getViewer: () => Promise.resolve(caG), withTransaction: (fn) => fn(fakeTx) },
      );
      const response = await guarded(
        new Request("https://evil.example/api/v1/test", {
          method: "POST",
          headers: {
            origin: "https://evil.example",
            "x-forwarded-host": "evil.example",
            "content-type": "application/json",
          },
          body: "{}",
        }),
      );
      expect(response.status).toBe(403);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("maps 401/403/409/422 cleanly and returns no data on unauthenticated", async () => {
    const unauthRes = await endpoint(
      new Request("https://portal.mirai.test/api/v1/students", { method: "GET" }),
      { getViewer: () => Promise.resolve(ANONYMOUS_VIEWER) },
    );
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await unauthRes.text()).toBe("");

    const extraKeyRes = await endpoint(
      new Request("https://portal.mirai.test/api/v1/students", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://portal.mirai.test",
        },
        body: JSON.stringify({ role: "super_admin" }),
      }),
      { getViewer: () => Promise.resolve(caG) },
    );
    expect(extraKeyRes.status).toBe(422);

    const incompleteRes = await endpoint(
      new Request("https://portal.mirai.test/api/v1/students", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://portal.mirai.test",
        },
        body: JSON.stringify({ campusFilter: "incomplete" }),
      }),
      { getViewer: () => Promise.resolve(caG) },
    );
    expect(incompleteRes.status).toBe(409);
  });
});

describe("recordAuthzDenied() rate-limited aggregation", () => {
  it("writes up to limit audit rows per window and aggregates further repeats", async () => {
    const store = createMemoryRateLimitStore();
    const writes: unknown[] = [];
    const mockDb = {
      insert: () => ({
        values: (val: unknown) => {
          writes.push(val);
          return {
            returning: () => Promise.resolve([{ id: "aud-1" }]),
          };
        },
      }),
    } as unknown as Executor;

    const now = new Date("2026-11-27T10:00:00Z");
    for (let i = 0; i < 5; i += 1) {
      const wrote = await recordAuthzDenied(
        {
          viewer: caG,
          actionKey: "students.read",
          module: "students",
          assignedCampusId: CAMPUS_G,
          requestedCampusId: CAMPUS_J,
        },
        { db: mockDb, store, now },
      );
      expect(wrote).toBe(true);
    }
    const sixth = await recordAuthzDenied(
      {
        viewer: caG,
        actionKey: "students.read",
        module: "students",
        assignedCampusId: CAMPUS_G,
        requestedCampusId: CAMPUS_J,
      },
      { db: mockDb, store, now },
    );
    expect(sixth).toBe(false);
    expect(writes).toHaveLength(5);
  });
});
