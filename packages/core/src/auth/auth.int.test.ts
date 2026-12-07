/**
 * Better Auth integration (Prompt 4.2; P4-AC-1, P4-AC-3). The auth instance runs against the test
 * database inside a rolled-back transaction, so nothing persists. Requests go through
 * `auth.handler`, exactly as /api/auth/* does in the web app.
 */
import { createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";

import { count, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { makeUser } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { createLogger } from "../log";
import { createAuth, hashIpAddress, type Auth } from "./instance";
import { DISABLED_AUTH_PATHS, SESSION_POLICY } from "./policy";
import { hashSessionToken } from "./session-adapter";
import { revokeAllSessionsForUser, revokeSession, touchSessionActivity } from "./sessions";

const BASE_URL = "http://localhost:3000";
const SECRET = randomBytes(32).toString("base64");
const PASSWORD = "correct-horse-battery";
const silent = createLogger({ name: "auth-test", level: "silent" });

function authFor(db: Executor, nodeEnv: "development" | "production" = "development"): Auth {
  return createAuth({ db, secret: SECRET, baseURL: BASE_URL, nodeEnv, logger: silent });
}

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE_URL}/api/auth${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: BASE_URL,
      "x-forwarded-for": "203.0.113.7",
      "user-agent": "vitest",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

/** A user with an email/password credential, created the way activation/bootstrap will. */
async function userWithPassword(
  db: Executor,
  auth: Auth,
  status: "active" | "disabled" = "active",
) {
  const u = await makeUser(db, { emailVerified: true, status });
  const ctx = await auth.$context;
  await db.insert(schema.account).values({
    userId: u.id,
    accountId: u.id,
    providerId: "credential",
    password: await ctx.password.hash(PASSWORD),
  });
  return u;
}

/** The session cookie as a `name=value` pair for follow-up requests. */
function sessionCookie(response: Response): string {
  const header = response.headers.getSetCookie().find((c) => c.includes("session_token="));
  if (!header) throw new Error("no session cookie set");
  return header.split(";")[0]!;
}

async function signIn(auth: Auth, email: string, password = PASSWORD) {
  return auth.handler(post("/sign-in/email", { email, password }));
}

// ---------------------------------------------------------------------------------------------
describe("P4-AC-1 public sign-up is disabled", () => {
  it("rejects POST /api/auth/sign-up/email and creates no user, account or session", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      const email = "new.person@students.mirai.test";
      const [before] = await db.select({ n: count() }).from(schema.user);

      const response = await auth.handler(
        post("/sign-up/email", { name: "New Person", email, password: "a-long-enough-password" }),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: "EMAIL_PASSWORD_SIGN_UP_DISABLED" });
      expect(response.headers.getSetCookie()).toEqual([]);
      const [after] = await db.select({ n: count() }).from(schema.user);
      expect(after?.n).toBe(before?.n);
      const byEmail = await db.select().from(schema.user).where(eq(schema.user.email, email));
      expect(byEmail).toEqual([]);
      const [sessions] = await db.select({ n: count() }).from(schema.session);
      expect(sessions?.n).toBe(0);
    }));

  it("rejects the server-side API too (auth.api.signUpEmail)", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      await expect(
        auth.api.signUpEmail({
          body: { name: "X", email: "x@students.mirai.test", password: "a-long-enough-password" },
        }),
      ).rejects.toMatchObject({ body: { code: "EMAIL_PASSWORD_SIGN_UP_DISABLED" } });
      const rows = await db
        .select()
        .from(schema.user)
        .where(eq(schema.user.email, "x@students.mirai.test"));
      expect(rows).toEqual([]);
    }));
});

describe("email and password sign-in (test-created user)", () => {
  it("signs in, stores a DB session with a hashed IP, and resolves it from the cookie", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      const u = await userWithPassword(db, auth);
      const started = Date.now();

      const response = await signIn(auth, u.email);
      expect(response.status).toBe(200);

      const [row] = await db.select().from(schema.session).where(eq(schema.session.userId, u.id));
      expect(row).toBeDefined();
      expect(row!.ipAddress).toBe(hashIpAddress(SECRET, "203.0.113.7"));
      expect(row!.ipAddress).not.toContain("203.0.113.7");
      expect(row!.userAgent).toBe("vitest");
      expect(row!.lastActiveAt).toBeInstanceOf(Date);
      // 7-day expiry (allow a minute of slack for slow runs).
      const expectedExpiry = started + SESSION_POLICY.expiresInSec * 1000;
      expect(Math.abs(row!.expiresAt.getTime() - expectedExpiry)).toBeLessThan(60_000);
      // The cookie carries the token plus an HMAC signature, not the bare stored token.
      const cookie = sessionCookie(response);
      expect(decodeURIComponent(cookie.split("=")[1]!)).not.toBe(row!.token);
      const raw = decodeURIComponent(cookie.split("=")[1]!).split(".")[0]!;
      expect(row!.token).toBe(hashSessionToken(raw));

      const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
      expect(session?.user.id).toBe(u.id);
      expect(session?.user.status).toBe("active");
      expect(session?.session.id).toBe(row!.id);
    }));

  it("refuses a wrong password with a generic error and no session", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      const u = await userWithPassword(db, auth);
      const response = await signIn(auth, u.email, "wrong-password-123");
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD" });
      const sessions = await db
        .select()
        .from(schema.session)
        .where(eq(schema.session.userId, u.id));
      expect(sessions).toEqual([]);
    }));

  it("gives a disabled user no session even with the right password", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      const u = await userWithPassword(db, auth, "disabled");
      const response = await signIn(auth, u.email);
      expect(response.status).not.toBe(200);
      expect(response.headers.getSetCookie().some((c) => c.includes("session_token="))).toBe(false);
      const sessions = await db
        .select()
        .from(schema.session)
        .where(eq(schema.session.userId, u.id));
      expect(sessions).toEqual([]);
    }));
});

describe("hashed session storage (Phase 24 audit)", () => {
  function signedCookie(token: string): string {
    const signature = createHmac("sha256", SECRET).update(token).digest("base64");
    return `msot.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
  }

  function totp(secret: string): string {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const bits = [...secret]
      .map((character) => {
        const value = alphabet.indexOf(character);
        if (value < 0) throw new Error("Invalid test TOTP key.");
        return value.toString(2).padStart(5, "0");
      })
      .join("");
    const groups = bits.match(/.{8}/g);
    if (!groups) throw new Error("Missing test TOTP key.");
    const key = Buffer.from(groups.map((group) => Number.parseInt(group, 2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const digest = createHmac("sha1", key).update(counter).digest();
    return ((digest.readUInt32BE(digest[digest.length - 1]! & 15) & 0x7fffffff) % 1_000_000)
      .toString()
      .padStart(6, "0");
  }

  it("MFA enrollment revokes every earlier session and retains only the verified replacement", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      const user = await userWithPassword(db, auth);
      await db.insert(schema.roleAssignment).values({ userId: user.id, role: "super_admin" });
      const first = sessionCookie(await signIn(auth, user.email));
      const second = sessionCookie(await signIn(auth, user.email));
      const headers = new Headers({ cookie: first });
      const setup = await auth.api.enableTwoFactor({ headers, body: { password: PASSWORD } });
      if (setup.method !== "totp") throw new Error("Expected TOTP enrollment.");
      const secret = new URL(setup.totpURI).searchParams.get("secret");
      if (!secret) throw new Error("Missing test TOTP setup key.");
      const verified = await auth.api.verifyTOTP({
        headers,
        body: { code: totp(secret) },
        asResponse: true,
      });
      expect(verified.status).toBe(200);
      const replacement = sessionCookie(verified);
      expect(await auth.api.getSession({ headers: new Headers({ cookie: first }) })).toBeNull();
      expect(await auth.api.getSession({ headers: new Headers({ cookie: second }) })).toBeNull();
      expect(
        await auth.api.getSession({
          headers: new Headers({ cookie: replacement }),
        }),
      ).not.toBeNull();
      const rows = await db.select().from(schema.session).where(eq(schema.session.userId, user.id));
      expect(rows).toHaveLength(1);
      const replacementToken = decodeURIComponent(replacement.split("=")[1]!).split(".")[0]!;
      expect(rows[0]!.token).toBe(hashSessionToken(replacementToken));
      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, user.id));
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        actorUserId: user.id,
        actorRoles: ["super_admin"],
        action: "auth.sessions_revoked",
        entityType: "user",
        meta: { reason: "mfa_enrolled", revoked: 2 },
      });
    }));

  it("rejects a correctly signed stored digest/reference, refreshes the raw cookie, and signs out", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      const user = await userWithPassword(db, auth);
      const cookie = sessionCookie(await signIn(auth, user.email));
      const raw = decodeURIComponent(cookie.split("=")[1]!).split(".")[0]!;
      const headers = new Headers({ cookie });
      const session = await auth.api.getSession({ headers });
      expect(session?.session.token).toBe(raw);
      expect(
        await auth.api.getSession({ headers: new Headers({ cookie: signedCookie(raw) }) }),
      ).not.toBeNull();
      const [stored] = await db
        .select()
        .from(schema.session)
        .where(eq(schema.session.id, session!.session.id));
      for (const value of [stored!.token, `session-ref:${stored!.token}`]) {
        expect(
          await auth.api.getSession({ headers: new Headers({ cookie: signedCookie(value) }) }),
        ).toBeNull();
      }
      // Force a rolling refresh without changing the browser's token.
      await db
        .update(schema.session)
        .set({
          expiresAt: new Date(Date.now() + 60_000),
          updatedAt: new Date(Date.now() - SESSION_POLICY.updateAgeSec * 1000 - 60_000),
        })
        .where(eq(schema.session.id, stored!.id));
      const refreshed = await auth.handler(
        new Request(`${BASE_URL}/api/auth/get-session`, { headers }),
      );
      expect(refreshed.status).toBe(200);
      const refreshedCookie = sessionCookie(refreshed);
      expect(decodeURIComponent(refreshedCookie.split("=")[1]!).split(".")[0]).toBe(raw);
      const [after] = await db
        .select()
        .from(schema.session)
        .where(eq(schema.session.id, stored!.id));
      expect(after!.token).toBe(hashSessionToken(raw));
      expect(after!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
      expect((await auth.handler(post("/sign-out", {}, { cookie: refreshedCookie }))).status).toBe(
        200,
      );
      expect(await auth.api.getSession({ headers })).toBeNull();
    }));

  it("lists revocation references, preserves the current device, and refuses foreign references", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      const user = await userWithPassword(db, auth);
      const foreign = await userWithPassword(db, auth);
      const currentCookie = sessionCookie(await signIn(auth, user.email));
      const otherCookie = sessionCookie(await signIn(auth, user.email));
      const foreignCookie = sessionCookie(await signIn(auth, foreign.email));
      const headers = new Headers({ cookie: currentCookie });
      const sessions = await auth.api.listSessions({ headers });
      expect(sessions).toHaveLength(2);
      const reference = sessions.find((session) => session.token.startsWith("session-ref:"))!.token;
      const [foreignRow] = await db
        .select()
        .from(schema.session)
        .where(eq(schema.session.userId, foreign.id));
      await auth.api.revokeSession({
        headers,
        body: { token: `session-ref:${foreignRow!.token}` },
      });
      expect(
        await auth.api.getSession({ headers: new Headers({ cookie: foreignCookie }) }),
      ).not.toBeNull();
      await auth.api.revokeSession({ headers, body: { token: reference } });
      expect(
        await auth.api.getSession({ headers: new Headers({ cookie: otherCookie }) }),
      ).toBeNull();
      const anotherCookie = sessionCookie(await signIn(auth, user.email));
      await auth.api.revokeOtherSessions({ headers });
      expect(await auth.api.getSession({ headers })).not.toBeNull();
      expect(
        await auth.api.getSession({ headers: new Headers({ cookie: anotherCookie }) }),
      ).toBeNull();
    }));

  it("backfills legacy sessions once and preserves their signed cookies", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      const user = await userWithPassword(db, auth);
      const cookie = sessionCookie(await signIn(auth, user.email));
      const raw = decodeURIComponent(cookie.split("=")[1]!).split(".")[0]!;
      await db.update(schema.session).set({ token: raw }).where(eq(schema.session.userId, user.id));
      const migration = await readFile(
        new URL("../../../db/migrations/0039_session_token_digests.sql", import.meta.url),
        "utf8",
      );
      await db.execute(sql.raw(migration));
      await db.execute(sql.raw(migration));
      expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).not.toBeNull();
      const [row] = await db
        .select()
        .from(schema.session)
        .where(eq(schema.session.userId, user.id));
      expect(row!.token).toBe(hashSessionToken(raw));
    }));
});

describe("P4-AC-3 cookie flags", () => {
  it("development: HttpOnly, SameSite=Lax, Path=/, not Secure, no __Secure- prefix", () =>
    withRollback(async (db) => {
      const auth = authFor(db, "development");
      const { authCookies } = await auth.$context;
      expect(authCookies.sessionToken.name).toBe("msot.session_token");
      expect(authCookies.sessionToken.attributes).toMatchObject({
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: false,
        maxAge: SESSION_POLICY.expiresInSec,
      });

      const u = await userWithPassword(db, auth);
      const header = (await signIn(auth, u.email)).headers
        .getSetCookie()
        .find((c) => c.startsWith("msot.session_token="));
      expect(header).toBeDefined();
      expect(header).toMatch(/;\s*HttpOnly/i);
      expect(header).toMatch(/;\s*SameSite=Lax/i);
      expect(header).toMatch(/;\s*Path=\//i);
      expect(header).not.toMatch(/;\s*Secure/i);
    }));

  it("production: Secure with the __Secure- prefix, still HttpOnly and SameSite=Lax", () =>
    withRollback(async (db) => {
      const auth = authFor(db, "production");
      const { authCookies } = await auth.$context;
      expect(authCookies.sessionToken.name).toBe("__Secure-msot.session_token");
      expect(authCookies.sessionToken.attributes).toMatchObject({
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: true,
      });
      for (const cookie of [authCookies.sessionData, authCookies.dontRememberToken]) {
        expect(cookie.name.startsWith("__Secure-")).toBe(true);
        expect(cookie.attributes).toMatchObject({ httpOnly: true, secure: true });
      }

      const u = await userWithPassword(db, auth);
      const header = (await signIn(auth, u.email)).headers
        .getSetCookie()
        .find((c) => c.startsWith("__Secure-msot.session_token="));
      expect(header).toMatch(/;\s*Secure/i);
      expect(header).toMatch(/;\s*HttpOnly/i);
      expect(header).toMatch(/;\s*SameSite=Lax/i);
    }));

  it("keeps sessions database-only (no cookie cache) so revocation is immediate", () =>
    withRollback(async (db) => {
      const { options } = await authFor(db).$context;
      expect(options.session?.cookieCache?.enabled).toBe(false);
      expect("secondaryStorage" in options).toBe(false);
      expect(options.telemetry?.enabled).toBe(false);
    }));
});

describe("unused endpoints are disabled", () => {
  it.each(["/update-user", "/change-email", "/delete-user", "/sign-in/social", "/verify-email"])(
    "%s returns 404",
    (path) =>
      withRollback(async (db) => {
        expect(DISABLED_AUTH_PATHS).toContain(path);
        const response = await authFor(db).handler(post(path, {}));
        expect(response.status).toBe(404);
      }),
  );
});

describe("session revocation helpers", () => {
  it("revokeSession ends one session; the cookie stops working on the next request", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      const u = await userWithPassword(db, auth);
      const cookie = sessionCookie(await signIn(auth, u.email));
      const [row] = await db.select().from(schema.session).where(eq(schema.session.userId, u.id));

      await expect(revokeSession(db, row!.id)).resolves.toBe(true);
      await expect(revokeSession(db, row!.id)).resolves.toBe(false);
      const after = await auth.api.getSession({ headers: new Headers({ cookie }) });
      expect(after).toBeNull();
    }));

  it("revokeAllSessionsForUser ends every session, or all but the current one", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      const u = await userWithPassword(db, auth);
      const other = await userWithPassword(db, auth);
      const cookies = [];
      for (let i = 0; i < 3; i++) cookies.push(sessionCookie(await signIn(auth, u.email)));
      const otherCookie = sessionCookie(await signIn(auth, other.email));

      const current = await auth.api.getSession({ headers: new Headers({ cookie: cookies[0]! }) });
      await expect(
        revokeAllSessionsForUser(db, u.id, { exceptSessionId: current!.session.id }),
      ).resolves.toBe(2);
      expect(
        await auth.api.getSession({ headers: new Headers({ cookie: cookies[0]! }) }),
      ).not.toBeNull();
      expect(
        await auth.api.getSession({ headers: new Headers({ cookie: cookies[1]! }) }),
      ).toBeNull();

      await expect(revokeAllSessionsForUser(db, u.id)).resolves.toBe(1);
      expect(
        await auth.api.getSession({ headers: new Headers({ cookie: cookies[0]! }) }),
      ).toBeNull();
      // Other users are untouched.
      expect(
        await auth.api.getSession({ headers: new Headers({ cookie: otherCookie }) }),
      ).not.toBeNull();
    }));

  it("touchSessionActivity is throttled to one write per interval", () =>
    withRollback(async (db) => {
      const auth = authFor(db);
      const u = await userWithPassword(db, auth);
      await signIn(auth, u.email);
      const [row] = await db.select().from(schema.session).where(eq(schema.session.userId, u.id));
      const now = new Date(row!.lastActiveAt.getTime() + 30_000);
      await expect(touchSessionActivity(db, row!, now)).resolves.toBe(false);
      const later = new Date(row!.lastActiveAt.getTime() + 61_000);
      await expect(touchSessionActivity(db, row!, later)).resolves.toBe(true);
      const [updated] = await db
        .select()
        .from(schema.session)
        .where(eq(schema.session.id, row!.id));
      expect(updated?.lastActiveAt.getTime()).toBe(later.getTime());
    }));
});
