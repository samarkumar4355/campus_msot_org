import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { z } from "zod";

import { loadServerEnv } from "@campus-msot/config/env";
import { getDb, schema, type Executor } from "@campus-msot/db";

import { writeAudit, type AuditActor } from "../audit";
import { createLogger, type Logger } from "../log";
import { getMailer, MailDeliveryError, sendStudentActivationEmail, type Mailer } from "../mail";
import { consume, hashRateLimitKey } from "../ratelimit";
import { hashOneTimeToken } from "./bootstrap";
import { AuthConfigError, createAuth, hashIpAddress, type Auth } from "./instance";
import { ACTIVATION_POLICY, PASSWORD_POLICY } from "./policy";
import { loadAuthRateLimits } from "./rate-limit-settings";

function requireAuthSecret(secret: string | undefined): string {
  if (!secret) {
    throw new AuthConfigError("BETTER_AUTH_SECRET is required to activate accounts.");
  }
  return secret;
}

const emailSchema = z.string().trim().pipe(z.email("Enter a valid email address."));

export class ActivationRateLimitError extends Error {
  override name = "ActivationRateLimitError";
  readonly retryAfterSec: number;

  constructor(retryAfterSec: number) {
    super("Too many activation requests. Please wait and try again later.");
    this.retryAfterSec = retryAfterSec;
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function extractEmailDomain(normalizedEmail: string): string {
  const at = normalizedEmail.lastIndexOf("@");
  if (at === -1 || at === normalizedEmail.length - 1) return "";
  return normalizedEmail.slice(at + 1);
}

/**
 * Match an email domain against an allowlist pattern (`kind = 'student'`).
 * Exact match by default; wildcard subdomain match only when stored as `*.domain`.
 */
export function matchesAllowedEmailDomain(emailDomain: string, allowedPattern: string): boolean {
  const domain = emailDomain.trim().toLowerCase();
  const pattern = allowedPattern.trim().toLowerCase();
  if (!domain || !pattern) return false;

  if (pattern.startsWith("*.")) {
    const base = pattern.slice(2);
    if (!base || base.includes("*")) return false;
    const suffix = `.${base}`;
    return domain.length > suffix.length && domain.endsWith(suffix);
  }

  return domain === pattern;
}

export async function isAllowedStudentEmailDomain(
  db: Executor,
  emailDomain: string,
): Promise<boolean> {
  const normalizedDomain = emailDomain.trim().toLowerCase();
  if (!normalizedDomain) return false;

  const activeRows = await db
    .select({ domain: schema.allowedEmailDomain.domain })
    .from(schema.allowedEmailDomain)
    .where(
      and(
        eq(schema.allowedEmailDomain.kind, "student"),
        eq(schema.allowedEmailDomain.active, true),
      ),
    );

  return activeRows.some((row) => matchesAllowedEmailDomain(normalizedDomain, row.domain));
}

export interface RequestStudentActivationInput {
  readonly email: string;
  readonly ip?: string;
  readonly userAgent?: string | null;
  readonly requestId?: string | null;
  readonly baseURL?: string;
  readonly secret?: string;
  readonly mailer?: Mailer;
  readonly logger?: Logger;
  readonly now?: Date;
  readonly actor?: AuditActor;
}

export interface RequestStudentActivationResult {
  readonly message: string;
}

function buildIpHash(secret: string | undefined, ip: string): string {
  if (secret) return hashIpAddress(secret, ip);
  return createHash("sha256").update(`ip:${ip}`).digest("hex").slice(0, 32);
}

export interface IssueStudentActivationOptions {
  readonly studentId: string;
  readonly campusId: string;
  readonly email: string;
  readonly fullName: string;
  readonly baseURL?: string;
  readonly mailer?: Mailer;
  readonly logger?: Logger;
  readonly now?: Date;
  readonly requestId?: string | null;
  readonly deleteOnMailError?: boolean;
}

/**
 * Create a 30-min single-use `student_activation` token (SHA-256 hashed) and send the activation
 * email. Shared by self-service activation requests and admin "Resend activation" (Prompt 8.3).
 */
export async function issueAndSendStudentActivation(
  db: Executor,
  options: IssueStudentActivationOptions,
): Promise<{ readonly tokenId: string }> {
  const now = options.now ?? new Date();
  const env = loadServerEnv();
  const baseURL = (options.baseURL ?? env.APP_BASE_URL ?? "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
  const logger = options.logger ?? createLogger({ name: "auth-activation", level: env.LOG_LEVEL });
  const mailer = options.mailer ?? getMailer();

  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashOneTimeToken(rawToken);
  const expiresAt = new Date(now.getTime() + ACTIVATION_POLICY.expiresInMs);

  const [createdToken] = await db
    .insert(schema.activationToken)
    .values({
      purpose: "student_activation",
      tokenHash,
      studentId: options.studentId,
      userId: null,
      expiresAt,
    })
    .returning({ id: schema.activationToken.id });
  if (!createdToken) throw new Error("activation_token insert returned no row");

  const activationUrl = `${baseURL}/activate/verify?token=${encodeURIComponent(rawToken)}`;
  try {
    await sendStudentActivationEmail(mailer, {
      to: options.email,
      recipientName: options.fullName,
      activationUrl,
      expiresInMinutes: ACTIVATION_POLICY.expiresInMinutes,
      ...(options.requestId ? { requestId: options.requestId } : {}),
    });
  } catch (error) {
    if (error instanceof MailDeliveryError && options.deleteOnMailError) {
      logger.error(
        {
          event: "auth.activation_email_failed",
          studentId: options.studentId,
          errorName: error.name,
        },
        "failed to deliver student activation email",
      );
      await db.delete(schema.activationToken).where(eq(schema.activationToken.id, createdToken.id));
    } else {
      throw error;
    }
  }
  return { tokenId: createdToken.id };
}

export interface ResendStudentActivationOptions {
  readonly studentId: string;
  readonly campusId: string;
  readonly email: string;
  readonly fullName: string;
  readonly secret?: string;
  readonly baseURL?: string;
  readonly mailer?: Mailer;
  readonly logger?: Logger;
  readonly now?: Date;
  readonly requestId?: string | null;
}

/**
 * Admin-initiated resend of a student activation email (Prompt 8.3). Rate-limited per email using
 * `rateLimits.auth.activationPerEmail` and reuses Phase 6 token creation.
 */
export async function resendStudentActivationForAdmin(
  db: Executor,
  options: ResendStudentActivationOptions,
): Promise<{ readonly tokenId: string }> {
  const now = options.now ?? new Date();
  const env = loadServerEnv();
  const secret = options.secret ?? env.BETTER_AUTH_SECRET;
  if (env.NODE_ENV === "production" && !secret) {
    throw new AuthConfigError("BETTER_AUTH_SECRET is required in production.");
  }
  const email = normalizeEmail(options.email);
  const limits = await loadAuthRateLimits(db);
  const limitRes = await consume(
    hashRateLimitKey("activation-email", email, secret),
    limits.activationPerEmail.limit,
    limits.activationPerEmail.windowSec,
    { db, now },
  );
  if (!limitRes.allowed) {
    throw new ActivationRateLimitError(limitRes.retryAfterSec);
  }
  return issueAndSendStudentActivation(db, {
    ...options,
    email,
    now,
    deleteOnMailError: false,
  });
}

/**
 * Request a student roster activation link (plan.md §6.2, §10.1 item 8):
 * - Normalises email (trim, lowercase)
 * - Enforces rate limits (5/hr per email, 20/hr per IP) regardless of eligibility
 * - Checks active `allowed_email_domain` (`kind = 'student'`, exact or `*.domain`)
 * - Looks up invited, unlinked student row (`status = 'invited'`, `user_id IS NULL`)
 * - When eligible: creates 30-min SHA-256 `student_activation` token, writes `auth.activation_requested`
 *   audit row with student ID only (never email in `meta`), and emails single-use link
 * - Always returns the identical generic message along the same code path.
 */
export async function requestStudentActivation(
  db: Executor = getDb(),
  options: RequestStudentActivationInput,
): Promise<RequestStudentActivationResult> {
  const parsedEmail = emailSchema.safeParse(options.email);
  if (!parsedEmail.success) {
    throw new RangeError("Enter a valid email address.");
  }

  const email = normalizeEmail(parsedEmail.data);
  const env = loadServerEnv();
  const secret = options.secret ?? env.BETTER_AUTH_SECRET;
  if (env.NODE_ENV === "production" && !secret) {
    throw new AuthConfigError("BETTER_AUTH_SECRET is required in production.");
  }

  const now = options.now ?? new Date();
  const ip = options.ip?.trim() || "local";
  const baseURL = (options.baseURL ?? env.APP_BASE_URL ?? "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
  const logger = options.logger ?? createLogger({ name: "auth-activation", level: env.LOG_LEVEL });
  const resolveMailer = () => options.mailer ?? getMailer();

  // Limits come from the HQ-editable `rateLimits.auth` setting (Prompt 7.4).
  const limits = await loadAuthRateLimits(db);
  const rateResults = await Promise.all([
    consume(
      hashRateLimitKey("activation-ip", ip, secret),
      limits.activationPerIp.limit,
      limits.activationPerIp.windowSec,
      { db, now },
    ),
    consume(
      hashRateLimitKey("activation-email", email, secret),
      limits.activationPerEmail.limit,
      limits.activationPerEmail.windowSec,
      { db, now },
    ),
  ]);
  const blocked = rateResults.find((res) => !res.allowed);
  if (blocked) {
    throw new ActivationRateLimitError(blocked.retryAfterSec);
  }

  const domain = extractEmailDomain(email);
  const domainAllowed = await isAllowedStudentEmailDomain(db, domain);

  if (domainAllowed) {
    const [eligibleStudent] = await db
      .select({
        id: schema.student.id,
        campusId: schema.student.campusId,
        fullName: schema.student.fullName,
        officialEmail: schema.student.officialEmail,
      })
      .from(schema.student)
      .where(
        and(
          eq(schema.student.officialEmail, email),
          eq(schema.student.status, "invited"),
          isNull(schema.student.userId),
        ),
      )
      .limit(1);

    if (eligibleStudent) {
      const ipHash = buildIpHash(secret, ip);
      const baseActor = options.actor ?? { kind: "anonymous" as const };
      const actor: AuditActor =
        baseActor.kind === "system"
          ? baseActor
          : {
              ...baseActor,
              ipHash,
              userAgent: options.userAgent ?? null,
            };

      await writeAudit(
        {
          actor,
          action: "auth.activation_requested",
          entityType: "student",
          entityId: eligibleStudent.id,
          campusId: eligibleStudent.campusId,
          meta: { studentId: eligibleStudent.id },
          requestId: options.requestId ?? null,
        },
        db,
      );

      await issueAndSendStudentActivation(db, {
        studentId: eligibleStudent.id,
        campusId: eligibleStudent.campusId,
        email: eligibleStudent.officialEmail,
        fullName: eligibleStudent.fullName,
        baseURL,
        mailer: resolveMailer(),
        logger,
        now,
        requestId: options.requestId ?? null,
        deleteOnMailError: true,
      });
    }
  }

  return { message: ACTIVATION_POLICY.genericRequestMessage };
}

export function normalizeRollNo(rollNo: string): string {
  return rollNo.trim().toUpperCase();
}

/**
 * Constant-time equality for normalised strings via fixed-length SHA-256 digests so comparison
 * never leaks roster roll-number length or short-circuits on prefix mismatch.
 */
export function constantTimeEqualNormalized(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a, "utf8").digest();
  const digestB = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(digestA, digestB);
}

/** Check without consuming whether a `student_activation` token exists, is unused, and unexpired. */
export async function isStudentActivationTokenValid(
  db: Executor = getDb(),
  rawToken: string,
  now: Date = new Date(),
): Promise<boolean> {
  const token = rawToken.trim();
  if (!token) return false;
  const tokenHash = hashOneTimeToken(token);

  const [row] = await db
    .select({
      id: schema.activationToken.id,
      status: schema.student.status,
      userId: schema.student.userId,
    })
    .from(schema.activationToken)
    .innerJoin(schema.student, eq(schema.student.id, schema.activationToken.studentId))
    .where(
      and(
        eq(schema.activationToken.tokenHash, tokenHash),
        eq(schema.activationToken.purpose, "student_activation"),
        isNull(schema.activationToken.usedAt),
        gt(schema.activationToken.expiresAt, now),
        lt(
          schema.activationToken.attempts,
          (await loadAuthRateLimits(db)).rollNumberAttemptsPerToken,
        ),
      ),
    )
    .limit(1);

  return Boolean(row && row.status === "invited" && row.userId === null);
}

export interface VerifyStudentActivationInput {
  readonly token: string;
  readonly rollNo: string;
  readonly newPassword: string;
  readonly ip?: string;
  readonly userAgent?: string | null;
  readonly requestId?: string | null;
  readonly secret?: string;
  /** Server-only provisioning instance (tests). Defaults to one bound to `db`. */
  readonly provisioningAuth?: Auth;
  readonly now?: Date;
}

export type VerifyStudentActivationResult =
  | {
      readonly status: "verified";
      readonly userId: string;
      readonly studentId: string;
      readonly email: string;
    }
  | {
      readonly status: "invalid";
      readonly reason: "invalid_token" | "wrong_roll_no" | "burned";
    };

/**
 * Verify a student activation token in ONE database transaction:
 * - Row-locks the token (`FOR UPDATE`) and checks existence, unused, unexpired, and attempt cap;
 * - Row-locks the invited student (`FOR UPDATE`) and compares normalised roll number in constant time;
 * - On roll-number mismatch: increments `attempts`; at 5 failures, burns the token (`used_at`)
 *   and returns a non-throwing result so the transaction commits the failure count;
 * - On match: creates the Better Auth user (`emailVerified: true`) and credential account via
 *   Better Auth's server `internalAdapter`, activates the student (`user_id`, `status = 'active'`,
 *   `activated_at`), marks the token used, and writes audit `auth.activate`.
 */
export async function verifyStudentActivation(
  db: Executor,
  options: VerifyStudentActivationInput,
): Promise<VerifyStudentActivationResult> {
  if (
    options.newPassword.length < PASSWORD_POLICY.minLength ||
    options.newPassword.length > PASSWORD_POLICY.maxLength
  ) {
    throw new RangeError(
      `Password must be between ${PASSWORD_POLICY.minLength} and ${PASSWORD_POLICY.maxLength} characters.`,
    );
  }

  const token = options.token.trim();
  const normalizedRollNo = normalizeRollNo(options.rollNo);
  if (!token || !normalizedRollNo) {
    return { status: "invalid", reason: "invalid_token" };
  }

  const env = loadServerEnv();
  const secret = options.secret ?? env.BETTER_AUTH_SECRET;
  if (env.NODE_ENV === "production" && !secret) {
    throw new AuthConfigError("BETTER_AUTH_SECRET is required in production.");
  }

  const now = options.now ?? new Date();
  const ip = options.ip?.trim() || "local";
  const tokenHash = hashOneTimeToken(token);
  const maxRollNoAttempts = (await loadAuthRateLimits(db)).rollNumberAttemptsPerToken;

  const [tok] = await db
    .select()
    .from(schema.activationToken)
    .where(
      and(
        eq(schema.activationToken.tokenHash, tokenHash),
        eq(schema.activationToken.purpose, "student_activation"),
      ),
    )
    .for("update")
    .limit(1);

  if (
    !tok ||
    tok.usedAt !== null ||
    tok.expiresAt <= now ||
    tok.attempts >= maxRollNoAttempts ||
    !tok.studentId
  ) {
    return { status: "invalid", reason: "invalid_token" };
  }

  const [rosterStudent] = await db
    .select()
    .from(schema.student)
    .where(eq(schema.student.id, tok.studentId))
    .for("update")
    .limit(1);

  if (!rosterStudent || rosterStudent.status !== "invited" || rosterStudent.userId !== null) {
    await db
      .update(schema.activationToken)
      .set({ usedAt: now })
      .where(eq(schema.activationToken.id, tok.id));
    return { status: "invalid", reason: "invalid_token" };
  }

  const rollMatches = constantTimeEqualNormalized(
    normalizedRollNo,
    normalizeRollNo(rosterStudent.rollNo),
  );
  if (!rollMatches) {
    const nextAttempts = tok.attempts + 1;
    const shouldBurn = nextAttempts >= maxRollNoAttempts;
    await db
      .update(schema.activationToken)
      .set({
        attempts: nextAttempts,
        ...(shouldBurn ? { usedAt: now } : {}),
      })
      .where(eq(schema.activationToken.id, tok.id));
    return { status: "invalid", reason: shouldBurn ? "burned" : "wrong_roll_no" };
  }

  const email = rosterStudent.officialEmail.toLowerCase();
  const [existingUser] = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, email))
    .limit(1);
  if (existingUser) {
    // An account already owns this address (e.g. a staff user): never link or overwrite it.
    return { status: "invalid", reason: "invalid_token" };
  }

  // Better Auth's documented server API (`auth.api.signUpEmail`) creates the user and its credential
  // account with the configured scrypt hasher. It runs on a server-only provisioning instance bound
  // to this transaction (sign-up enabled, autoSignIn off); the public /api/auth handler keeps
  // sign-up disabled (P4-AC-1).
  const provisioningAuth =
    options.provisioningAuth ??
    createAuth({
      db,
      secret: requireAuthSecret(secret),
      baseURL: env.APP_BASE_URL,
      nodeEnv: env.NODE_ENV,
      serverProvisioning: true,
      logger: createLogger({ name: "auth-activation", level: env.LOG_LEVEL }),
    });
  const signUp = await provisioningAuth.api.signUpEmail({
    body: { email, password: options.newPassword, name: rosterStudent.fullName },
  });

  // With autoSignIn off, Better Auth answers a duplicate email with a synthetic user, so confirm the
  // row really exists before linking it.
  const [createdUser] = await db
    .update(schema.user)
    .set({ emailVerified: true })
    .where(and(eq(schema.user.id, signUp.user.id), eq(schema.user.email, email)))
    .returning({ id: schema.user.id, email: schema.user.email });
  if (!createdUser) {
    throw new Error("Better Auth signUpEmail did not create the activation user");
  }

  const [updatedStudent] = await db
    .update(schema.student)
    .set({
      userId: createdUser.id,
      status: "active",
      activatedAt: now,
    })
    .where(
      and(
        eq(schema.student.id, rosterStudent.id),
        eq(schema.student.status, "invited"),
        isNull(schema.student.userId),
      ),
    )
    .returning({ id: schema.student.id });

  if (!updatedStudent) {
    throw new Error("Failed to link activated user to invited student row");
  }

  await db
    .update(schema.activationToken)
    .set({ usedAt: now })
    .where(eq(schema.activationToken.id, tok.id));

  await writeAudit(
    {
      actor: {
        kind: "user",
        userId: createdUser.id,
        roles: ["student"],
        ipHash: buildIpHash(secret, ip),
        userAgent: options.userAgent ?? null,
      },
      action: "auth.activate",
      entityType: "student",
      entityId: rosterStudent.id,
      campusId: rosterStudent.campusId,
      before: { status: "invited", userId: null },
      after: { status: "active", userId: createdUser.id },
      meta: { studentId: rosterStudent.id },
      requestId: options.requestId ?? null,
    },
    db,
  );

  return {
    status: "verified",
    userId: createdUser.id,
    studentId: rosterStudent.id,
    email: createdUser.email,
  };
}
