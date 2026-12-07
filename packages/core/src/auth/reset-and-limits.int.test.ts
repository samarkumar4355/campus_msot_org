/**
 * Integration tests for Prompt 4.3: password reset token lifecycle and auth rate limits
 * (P4-AC-4, P4-AC-5). Runs inside rolled-back transactions against PostgreSQL.
 */
import { randomBytes } from "node:crypto";

import { eq } from "drizzle-orm";
import nodemailer, {
  type SendMailOptions,
  type SentMessageInfo,
  type Transporter,
} from "nodemailer";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { makeUser } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { createLogger } from "../log";
import { createMailer, type Mailer } from "../mail";
import { createAuth, type Auth } from "./instance";
import { PASSWORD_RESET_POLICY } from "./policy";

const BASE_URL = "http://localhost:3000";
const SECRET = randomBytes(32).toString("base64");
const INITIAL_PASSWORD = "correct-horse-battery";
const NEW_PASSWORD = "new-secure-passphrase-42";
const silent = createLogger({ name: "auth-reset-test", level: "silent" });

interface CapturedEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

function createMemoryMailer() {
  const sent: CapturedEmail[] = [];
  const baseTransport = nodemailer.createTransport({ jsonTransport: true });
  const transport = {
    ...baseTransport,
    async sendMail(options: SendMailOptions) {
      const info = await baseTransport.sendMail(options);
      sent.push({
        to: typeof options.to === "string" ? options.to : "",
        subject: typeof options.subject === "string" ? options.subject : "",
        text: typeof options.text === "string" ? options.text : "",
        html: typeof options.html === "string" ? options.html : "",
      });
      return info;
    },
  } as unknown as Transporter<SentMessageInfo>;

  const mailer: Mailer = createMailer({
    transport,
    defaultFrom: "Campus MSOT <no-reply@mirai.test>",
    logger: silent,
  });
  return { mailer, sent };
}

function authWithMailer(db: Executor, mailer: Mailer): Auth {
  return createAuth({
    db,
    secret: SECRET,
    baseURL: BASE_URL,
    nodeEnv: "development",
    logger: silent,
    mailer,
  });
}

function post(path: string, body: unknown, ip = "203.0.113.10"): Request {
  return new Request(`${BASE_URL}/api/auth${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: BASE_URL,
      "x-forwarded-for": ip,
      "user-agent": "vitest",
    },
    body: JSON.stringify(body),
  });
}

async function createUserWithPassword(
  db: Executor,
  auth: Auth,
  status: "active" | "disabled" = "active",
) {
  const user = await makeUser(db, { emailVerified: true, status });
  const ctx = await auth.$context;
  await db.insert(schema.account).values({
    userId: user.id,
    accountId: user.id,
    providerId: "credential",
    password: await ctx.password.hash(INITIAL_PASSWORD),
  });
  return user;
}

function sessionCookie(response: Response): string {
  const header = response.headers.getSetCookie().find((c) => c.includes("session_token="));
  if (!header) throw new Error("no session cookie set");
  return header.split(";")[0]!;
}

function extractResetToken(text: string): string {
  const match = text.match(/\/reset-password\?token=([^\s&]+)/);
  if (!match?.[1]) throw new Error("reset token URL not found in email body");
  return decodeURIComponent(match[1]);
}

describe("P4-AC-4 password reset lifecycle", () => {
  it("issues a hashed 30-min single-use token, revokes all sessions, and emails notification", () =>
    withRollback(async (db) => {
      const { mailer, sent } = createMemoryMailer();
      const auth = authWithMailer(db, mailer);
      const user = await createUserWithPassword(db, auth);
      const bystander = await createUserWithPassword(db, auth);

      // Sign in twice for `user` and once for `bystander`.
      const cookieA = sessionCookie(
        await auth.handler(
          post("/sign-in/email", { email: user.email, password: INITIAL_PASSWORD }, "198.51.100.1"),
        ),
      );
      const cookieB = sessionCookie(
        await auth.handler(
          post("/sign-in/email", { email: user.email, password: INITIAL_PASSWORD }, "198.51.100.2"),
        ),
      );
      const bystanderCookie = sessionCookie(
        await auth.handler(
          post(
            "/sign-in/email",
            { email: bystander.email, password: INITIAL_PASSWORD },
            "198.51.100.3",
          ),
        ),
      );

      const started = Date.now();
      const reqRes = await auth.handler(post("/request-password-reset", { email: user.email }));
      expect(reqRes.status).toBe(200);
      const reqBody = (await reqRes.json()) as { status: boolean; message: string };
      expect(reqBody.status).toBe(true);

      // Non-existent user gets the exact same response shape and sends no email.
      const unknownRes = await auth.handler(
        post("/request-password-reset", { email: "nobody@students.mirai.test" }),
      );
      expect(unknownRes.status).toBe(200);
      expect(await unknownRes.json()).toEqual(reqBody);
      expect(sent).toHaveLength(1);

      const resetEmail = sent[0]!;
      expect(resetEmail.to).toBe(user.email);
      const token = extractResetToken(resetEmail.text);

      // Stored verification identifier is hashed (never plaintext token) and expires in ~30 min.
      const verifications = await db
        .select()
        .from(schema.verification)
        .where(eq(schema.verification.value, user.id));
      expect(verifications).toHaveLength(1);
      const v = verifications[0]!;
      expect(v.identifier).not.toContain(token);
      const expectedExpiry = started + PASSWORD_RESET_POLICY.expiresInSec * 1000;
      expect(Math.abs(v.expiresAt.getTime() - expectedExpiry)).toBeLessThan(60_000);

      // Password shorter than 10 chars fails without consuming the token.
      const tooShort = await auth.handler(post("/reset-password", { token, newPassword: "short" }));
      expect(tooShort.status).toBe(400);
      expect(
        await db.select().from(schema.verification).where(eq(schema.verification.value, user.id)),
      ).toHaveLength(1);

      // Valid reset updates password, consumes token, revokes all sessions, and notifies.
      const resetRes = await auth.handler(
        post("/reset-password", { token, newPassword: NEW_PASSWORD }),
      );
      expect(resetRes.status).toBe(200);
      expect(await resetRes.json()).toEqual({ status: true });

      expect(
        await db.select().from(schema.verification).where(eq(schema.verification.value, user.id)),
      ).toEqual([]);
      expect(
        await db.select().from(schema.session).where(eq(schema.session.userId, user.id)),
      ).toEqual([]);
      expect(await auth.api.getSession({ headers: new Headers({ cookie: cookieA }) })).toBeNull();
      expect(await auth.api.getSession({ headers: new Headers({ cookie: cookieB }) })).toBeNull();
      // Bystander session stays intact.
      expect(
        await auth.api.getSession({ headers: new Headers({ cookie: bystanderCookie }) }),
      ).not.toBeNull();

      // Reusing the same token is rejected (single-use).
      const replayRes = await auth.handler(
        post("/reset-password", { token, newPassword: "another-valid-password" }),
      );
      expect(replayRes.status).toBe(400);
      expect(await replayRes.json()).toMatchObject({ code: "INVALID_TOKEN" });

      // Old password fails; new password works.
      const oldSignIn = await auth.handler(
        post("/sign-in/email", { email: user.email, password: INITIAL_PASSWORD }, "198.51.100.4"),
      );
      expect(oldSignIn.status).toBe(401);
      const newSignIn = await auth.handler(
        post("/sign-in/email", { email: user.email, password: NEW_PASSWORD }, "198.51.100.5"),
      );
      expect(newSignIn.status).toBe(200);

      // Notification email was sent on reset.
      expect(sent).toHaveLength(2);
      expect(sent[1]!.to).toBe(user.email);
      expect(sent[1]!.subject).toBe("Your Campus MSOT password was changed");
      expect(sent[1]!.text).toContain("All active sessions have been signed out");
    }));

  it("rejects an expired reset token", () =>
    withRollback(async (db) => {
      const { mailer, sent } = createMemoryMailer();
      const auth = authWithMailer(db, mailer);
      const user = await createUserWithPassword(db, auth);

      await auth.handler(post("/request-password-reset", { email: user.email }));
      const token = extractResetToken(sent[0]!.text);

      // Expire the verification row in DB.
      await db
        .update(schema.verification)
        .set({ expiresAt: new Date(Date.now() - 10_000) })
        .where(eq(schema.verification.value, user.id));

      const res = await auth.handler(post("/reset-password", { token, newPassword: NEW_PASSWORD }));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "INVALID_TOKEN" });

      // Original password still works.
      const signInRes = await auth.handler(
        post("/sign-in/email", { email: user.email, password: INITIAL_PASSWORD }),
      );
      expect(signInRes.status).toBe(200);
    }));

  it("sends no reset email for disabled users while returning a generic 200", () =>
    withRollback(async (db) => {
      const { mailer, sent } = createMemoryMailer();
      const auth = authWithMailer(db, mailer);
      const user = await createUserWithPassword(db, auth, "disabled");

      const res = await auth.handler(post("/request-password-reset", { email: user.email }));
      expect(res.status).toBe(200);
      expect(sent).toEqual([]);
    }));
});

describe("P4-AC-5 auth rate limits", () => {
  it("blocks the 6th login attempt for the same email inside 15 minutes", () =>
    withRollback(async (db) => {
      const { mailer } = createMemoryMailer();
      const auth = authWithMailer(db, mailer);
      const user = await createUserWithPassword(db, auth);

      // Use distinct IPs so only the 5/15m per-email limit triggers.
      for (let i = 1; i <= 5; i++) {
        const res = await auth.handler(
          post(
            "/sign-in/email",
            { email: user.email, password: "wrong-password" },
            `198.51.100.${i}`,
          ),
        );
        expect(res.status).toBe(401);
      }

      const sixth = await auth.handler(
        post("/sign-in/email", { email: user.email, password: INITIAL_PASSWORD }, "198.51.100.6"),
      );
      expect(sixth.status).toBe(429);
      expect(sixth.headers.get("retry-after")).toBeTruthy();

      // Another email from a fresh IP is unaffected.
      const other = await createUserWithPassword(db, auth);
      const otherRes = await auth.handler(
        post("/sign-in/email", { email: other.email, password: INITIAL_PASSWORD }, "198.51.100.7"),
      );
      expect(otherRes.status).toBe(200);
    }));

  it("blocks the 31st login attempt from the same IP inside 15 minutes", () =>
    withRollback(async (db) => {
      const { mailer } = createMemoryMailer();
      const auth = authWithMailer(db, mailer);
      const sharedIp = "203.0.113.77";

      for (let i = 1; i <= 30; i++) {
        const res = await auth.handler(
          post(
            "/sign-in/email",
            { email: `probe-${i}@students.mirai.test`, password: "wrong-password" },
            sharedIp,
          ),
        );
        expect(res.status).toBe(401);
      }

      const thirtyFirst = await auth.handler(
        post(
          "/sign-in/email",
          { email: "probe-31@students.mirai.test", password: "wrong-password" },
          sharedIp,
        ),
      );
      expect(thirtyFirst.status).toBe(429);
    }));

  it("blocks the 4th password reset request for the same email within an hour", () =>
    withRollback(async (db) => {
      const { mailer, sent } = createMemoryMailer();
      const auth = authWithMailer(db, mailer);
      const user = await createUserWithPassword(db, auth);

      for (let i = 1; i <= 3; i++) {
        const res = await auth.handler(post("/request-password-reset", { email: user.email }));
        expect(res.status).toBe(200);
      }
      expect(sent).toHaveLength(3);

      // 4th via HTTP and via auth.api both fail with 429 and send no email.
      const fourthHttp = await auth.handler(post("/request-password-reset", { email: user.email }));
      expect(fourthHttp.status).toBe(429);
      await expect(
        auth.api.requestPasswordReset({
          body: { email: user.email },
          headers: new Headers({ "x-forwarded-for": "203.0.113.10" }),
        }),
      ).rejects.toMatchObject({ statusCode: 429 });
      expect(sent).toHaveLength(3);
    }));
});
