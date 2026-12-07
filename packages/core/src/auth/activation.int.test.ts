/**
 * Integration tests for Prompt 6.2: student activation request (domain allowlist, roster lookup,
 * token storage, audit log, Mailpit delivery, rate limits, and enumeration safety).
 */
import { randomBytes, randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import nodemailer, {
  type SendMailOptions,
  type SentMessageInfo,
  type Transporter,
} from "nodemailer";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { makeCampus, makeStudent, makeUser } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { createLogger } from "../log";
import { createMailer, getMailer, type Mailer } from "../mail";
import { ACTIVATION_POLICY, ActivationRateLimitError, requestStudentActivation } from "./index";

const BASE_URL = "http://localhost:3000";
const SECRET = randomBytes(32).toString("base64");
const MAILPIT_PORT = process.env.MAILPIT_UI_PORT ?? "8025";
const MAILPIT_BASE = `http://127.0.0.1:${MAILPIT_PORT}`;
const silent = createLogger({ name: "activation-int-test", level: "silent" });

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

interface MailpitSearchSummary {
  ID: string;
  Subject: string;
  To?: Array<{ Address: string; Name: string }>;
}

interface MailpitMessage {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
}

async function isMailpitReachable(): Promise<boolean> {
  try {
    const res = await fetch(`${MAILPIT_BASE}/api/v1/info`);
    return res.ok;
  } catch {
    return false;
  }
}

async function fetchMailpitMessages(toEmail: string): Promise<MailpitMessage[]> {
  const searchUrl = `${MAILPIT_BASE}/api/v1/search?query=${encodeURIComponent(`to:${toEmail}`)}`;
  const res = await fetch(searchUrl);
  if (!res.ok) throw new Error(`Mailpit search failed with ${res.status}`);
  const data = (await res.json()) as { messages: MailpitSearchSummary[] };
  const messages: MailpitMessage[] = [];
  for (const summary of data.messages) {
    const msgRes = await fetch(`${MAILPIT_BASE}/api/v1/message/${encodeURIComponent(summary.ID)}`);
    if (!msgRes.ok) throw new Error(`Mailpit fetch message failed with ${msgRes.status}`);
    messages.push((await msgRes.json()) as MailpitMessage);
  }
  return messages;
}

async function deleteMailpitMessages(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await fetch(`${MAILPIT_BASE}/api/v1/messages`, {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ IDs: ids }),
  }).catch(() => undefined);
}

describe("P6-AC-1, P6-AC-2, P6-AC-4 student activation request", () => {
  it("handles all four eligibility cases with identical responses (enumeration safety)", () =>
    withRollback(async (db) => {
      const campus = await makeCampus(db);
      const uniqueTag = randomUUID().slice(0, 8);
      const { mailer, sent } = createMemoryMailer();

      await db.insert(schema.allowedEmailDomain).values([
        { domain: "students.mirai.test", kind: "student", active: true },
        { domain: "staff.mirai.test", kind: "staff", active: true },
        { domain: "inactive.mirai.test", kind: "student", active: false },
      ]);

      // 1. Non-allowed domain (even if a student row somehow exists or staff domain is used)
      const nonAllowedEmail = `outsider.${uniqueTag}@outside.example`;
      await makeStudent(db, campus.id, {
        officialEmail: nonAllowedEmail,
        status: "invited",
        userId: null,
      });
      const staffDomainEmail = `staff.${uniqueTag}@staff.mirai.test`;
      const inactiveDomainEmail = `old.${uniqueTag}@inactive.mirai.test`;

      // 2. Allowed domain with NO roster record
      const missingRosterEmail = `missing.${uniqueTag}@students.mirai.test`;

      // 3. Already-activated student (active + userId linked)
      const activeUser = await makeUser(db, {
        email: `active.${uniqueTag}@students.mirai.test`,
        emailVerified: true,
      });
      const activeStudent = await makeStudent(db, campus.id, {
        officialEmail: activeUser.email,
        status: "active",
        userId: activeUser.id,
      });

      // 4. Eligible invited roster student (user_id NULL, status = 'invited')
      const eligibleEmail = `eligible.${uniqueTag}@students.mirai.test`;
      const eligibleStudent = await makeStudent(db, campus.id, {
        officialEmail: eligibleEmail,
        status: "invited",
        userId: null,
      });

      const resNonAllowed = await requestStudentActivation(db, {
        email: nonAllowedEmail,
        ip: "198.51.100.1",
        baseURL: BASE_URL,
        secret: SECRET,
        mailer,
      });
      const resStaffDomain = await requestStudentActivation(db, {
        email: staffDomainEmail,
        ip: "198.51.100.2",
        baseURL: BASE_URL,
        secret: SECRET,
        mailer,
      });
      const resInactiveDomain = await requestStudentActivation(db, {
        email: inactiveDomainEmail,
        ip: "198.51.100.3",
        baseURL: BASE_URL,
        secret: SECRET,
        mailer,
      });
      const resNoRoster = await requestStudentActivation(db, {
        email: missingRosterEmail,
        ip: "198.51.100.4",
        baseURL: BASE_URL,
        secret: SECRET,
        mailer,
      });
      const resAlreadyActive = await requestStudentActivation(db, {
        email: activeStudent.officialEmail,
        ip: "198.51.100.5",
        baseURL: BASE_URL,
        secret: SECRET,
        mailer,
      });
      // Also verify email normalization (trim + mixed case) on the eligible student.
      const started = Date.now();
      const resEligible = await requestStudentActivation(db, {
        email: `  ${eligibleEmail.toUpperCase()}  `,
        ip: "198.51.100.6",
        userAgent: "vitest-agent",
        requestId: "req-act-eligible",
        baseURL: BASE_URL,
        secret: SECRET,
        mailer,
      });

      // Identical response bodies across every eligibility case
      const expectedBody = { message: ACTIVATION_POLICY.genericRequestMessage };
      expect(resNonAllowed).toEqual(expectedBody);
      expect(resStaffDomain).toEqual(expectedBody);
      expect(resInactiveDomain).toEqual(expectedBody);
      expect(resNoRoster).toEqual(expectedBody);
      expect(resAlreadyActive).toEqual(expectedBody);
      expect(resEligible).toEqual(expectedBody);

      // Exactly one email sent, only to the eligible student
      expect(sent).toHaveLength(1);
      expect(sent[0]!.to).toBe(eligibleEmail);
      const tokenMatch = sent[0]!.text.match(/\/activate\/verify\?token=([^\s&]+)/);
      expect(tokenMatch?.[1]).toBeTruthy();
      const rawToken = decodeURIComponent(tokenMatch![1]!);

      // Token stored as SHA-256 hash (never plaintext) with 30-minute expiry
      const tokens = await db
        .select()
        .from(schema.activationToken)
        .where(eq(schema.activationToken.studentId, eligibleStudent.id));
      expect(tokens).toHaveLength(1);
      const tok = tokens[0]!;
      expect(tok.purpose).toBe("student_activation");
      expect(tok.userId).toBeNull();
      expect(tok.usedAt).toBeNull();
      expect(tok.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(tok.tokenHash).not.toBe(rawToken);
      const expectedExpiry = started + ACTIVATION_POLICY.expiresInMs;
      expect(Math.abs(tok.expiresAt.getTime() - expectedExpiry)).toBeLessThan(60_000);

      // No tokens for ineligible students
      const activeStudentTokens = await db
        .select()
        .from(schema.activationToken)
        .where(eq(schema.activationToken.studentId, activeStudent.id));
      expect(activeStudentTokens).toHaveLength(0);

      // Audit row auth.activation_requested contains studentId only, never email in meta
      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "auth.activation_requested"));
      expect(audits).toHaveLength(1);
      const audit = audits[0]!;
      expect(audit.entityType).toBe("student");
      expect(audit.entityId).toBe(eligibleStudent.id);
      expect(audit.campusId).toBe(campus.id);
      expect(audit.meta).toEqual({ studentId: eligibleStudent.id });
      expect(JSON.stringify(audit.meta)).not.toContain(eligibleEmail);
      expect(audit.requestId).toBe("req-act-eligible");
    }));

  it("delivers exactly one activation email in Mailpit for an eligible student", () =>
    withRollback(async (db) => {
      const reachable = await isMailpitReachable();
      if (!reachable) {
        if (process.env.CI) return;
        throw new Error(`Mailpit is not reachable at ${MAILPIT_BASE}; run docker compose up -d`);
      }

      const campus = await makeCampus(db);
      await db
        .insert(schema.allowedEmailDomain)
        .values({ domain: "students.mirai.test", kind: "student", active: true });

      const recipient = `mailpit.act.${randomUUID().slice(0, 8)}@students.mirai.test`;
      await makeStudent(db, campus.id, {
        officialEmail: recipient,
        fullName: "Mailpit Activation Student",
        status: "invited",
        userId: null,
      });

      const deliveredIds: string[] = [];
      try {
        const res = await requestStudentActivation(db, {
          email: recipient,
          ip: "198.51.100.40",
          baseURL: BASE_URL,
          secret: SECRET,
          mailer: getMailer(),
        });
        expect(res).toEqual({ message: ACTIVATION_POLICY.genericRequestMessage });

        const messages = await fetchMailpitMessages(recipient);
        for (const msg of messages) deliveredIds.push(msg.ID);
        expect(messages).toHaveLength(1);
        expect(messages[0]!.Subject).toBe("Activate your Campus MSOT student account");
        expect(messages[0]!.Text).toContain("/activate/verify?token=");
        expect(messages[0]!.Text).toContain("30 minutes");
      } finally {
        await deleteMailpitMessages(deliveredIds);
      }
    }));

  it("enforces activation rate limits: 5 per hour per email and 20 per hour per IP", () =>
    withRollback(async (db) => {
      const { mailer } = createMemoryMailer();
      const targetEmail = `ratelimit.${randomUUID().slice(0, 8)}@students.mirai.test`;

      // 5 requests for the same email across distinct IPs succeed; 6th fails
      for (let i = 1; i <= 5; i++) {
        const res = await requestStudentActivation(db, {
          email: targetEmail,
          ip: `198.51.101.${i}`,
          baseURL: BASE_URL,
          secret: SECRET,
          mailer,
        });
        expect(res).toEqual({ message: ACTIVATION_POLICY.genericRequestMessage });
      }

      await expect(
        requestStudentActivation(db, {
          email: targetEmail,
          ip: "198.51.101.6",
          baseURL: BASE_URL,
          secret: SECRET,
          mailer,
        }),
      ).rejects.toBeInstanceOf(ActivationRateLimitError);

      // 20 requests from one shared IP with distinct emails succeed; 21st fails
      const sharedIp = `203.0.113.${Math.floor(Math.random() * 200) + 10}`;
      const runTag = randomUUID().slice(0, 8);
      for (let i = 1; i <= 20; i++) {
        const res = await requestStudentActivation(db, {
          email: `ipprobe-${runTag}-${i}@students.mirai.test`,
          ip: sharedIp,
          baseURL: BASE_URL,
          secret: SECRET,
          mailer,
        });
        expect(res).toEqual({ message: ACTIVATION_POLICY.genericRequestMessage });
      }

      await expect(
        requestStudentActivation(db, {
          email: `ipprobe-${runTag}-21@students.mirai.test`,
          ip: sharedIp,
          baseURL: BASE_URL,
          secret: SECRET,
          mailer,
        }),
      ).rejects.toBeInstanceOf(ActivationRateLimitError);
    }));
});
