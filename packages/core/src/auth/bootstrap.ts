import { createHash, randomBytes } from "node:crypto";

import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { getDb, schema, type Executor } from "@campus-msot/db";

import { writeAudit } from "../audit";
import { getAuth, type Auth } from "./instance";
import { PASSWORD_POLICY, SET_PASSWORD_POLICY } from "./policy";

export class BootstrapError extends Error {
  override name = "BootstrapError";
}

export class InvalidSetPasswordTokenError extends Error {
  override name = "InvalidSetPasswordTokenError";
}

const emailSchema = z.string().trim().pipe(z.email("Enter a valid email address."));

export function hashOneTimeToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export interface BootstrapSuperAdminOptions {
  email: string;
  name?: string;
  baseURL: string;
  now?: Date;
  requestId?: string;
}

export interface BootstrapSuperAdminResult {
  userId: string;
  grantId: string;
  auditId: string;
  email: string;
  setPasswordUrl: string;
  expiresAt: Date;
}

/**
 * Provision the first Super Admin (plan.md §10.1 item 6):
 * - refuses if the email already holds an active `super_admin` grant (or already exists);
 * - creates the user without a password + the `role_assignment(super_admin)` grant;
 * - writes an insert-only `role.assign` audit row with actor `system:bootstrap`;
 * - stores only the SHA-256 hash of a 30-minute `set_password` token and returns the URL once.
 */
export async function bootstrapSuperAdmin(
  db: Executor,
  options: BootstrapSuperAdminOptions,
): Promise<BootstrapSuperAdminResult> {
  const parsedEmail = emailSchema.safeParse(options.email);
  if (!parsedEmail.success) {
    throw new BootstrapError("Invalid --email address.");
  }
  const email = parsedEmail.data.toLowerCase();
  const displayName = options.name?.trim() || "Super Admin";
  if (displayName.length > 200) {
    throw new BootstrapError("Name must be at most 200 characters.");
  }

  const now = options.now ?? new Date();
  const expiresAt = new Date(now.getTime() + SET_PASSWORD_POLICY.expiresInMs);

  const [existingUser] = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, email))
    .limit(1);

  if (existingUser) {
    const [activeGrant] = await db
      .select({ id: schema.roleAssignment.id })
      .from(schema.roleAssignment)
      .where(
        and(
          eq(schema.roleAssignment.userId, existingUser.id),
          eq(schema.roleAssignment.role, "super_admin"),
          isNull(schema.roleAssignment.revokedAt),
        ),
      )
      .limit(1);
    if (activeGrant) {
      throw new BootstrapError(`Refused: ${email} already holds an active super_admin grant.`);
    }
    throw new BootstrapError(`Refused: a user account already exists for ${email}.`);
  }

  const [createdUser] = await db
    .insert(schema.user)
    .values({
      email,
      name: displayName,
      emailVerified: true,
      status: "active",
      twoFactorEnabled: false,
    })
    .returning();
  if (!createdUser) throw new Error("failed to create user row");

  const [grant] = await db
    .insert(schema.roleAssignment)
    .values({
      userId: createdUser.id,
      role: "super_admin",
      campusId: null,
      title: null,
      grantedBy: null,
      reason: "Initial Super Admin CLI bootstrap",
    })
    .returning();
  if (!grant) throw new Error("failed to create super_admin grant");

  const audit = await writeAudit(
    {
      actor: { kind: "system", label: "system:bootstrap" },
      action: "role.assign",
      entityType: "role_assignment",
      entityId: grant.id,
      after: {
        userId: createdUser.id,
        role: "super_admin",
        campusId: null,
      },
      meta: { source: "cli.bootstrap_super_admin" },
      ...(options.requestId ? { requestId: options.requestId } : {}),
    },
    db,
  );

  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashOneTimeToken(rawToken);

  await db.insert(schema.activationToken).values({
    purpose: "set_password",
    tokenHash,
    studentId: null,
    userId: createdUser.id,
    expiresAt,
  });

  const normalizedBaseUrl = options.baseURL.replace(/\/+$/, "");
  return {
    userId: createdUser.id,
    grantId: grant.id,
    auditId: audit.id,
    email: createdUser.email,
    setPasswordUrl: `${normalizedBaseUrl}/set-password?token=${encodeURIComponent(rawToken)}`,
    expiresAt,
  };
}

/** Check without consuming whether a `set_password` token is valid and unused for an active user. */
export async function isSetPasswordTokenValid(
  db: Executor = getDb(),
  rawToken: string,
  now: Date = new Date(),
): Promise<boolean> {
  const token = rawToken.trim();
  if (!token) return false;
  const tokenHash = hashOneTimeToken(token);
  const [row] = await db
    .select({ id: schema.activationToken.id, status: schema.user.status })
    .from(schema.activationToken)
    .innerJoin(schema.user, eq(schema.user.id, schema.activationToken.userId))
    .where(
      and(
        eq(schema.activationToken.tokenHash, tokenHash),
        eq(schema.activationToken.purpose, "set_password"),
        isNull(schema.activationToken.usedAt),
        gt(schema.activationToken.expiresAt, now),
      ),
    )
    .limit(1);
  return row?.status === "active";
}

export interface CompleteSetPasswordOptions {
  token: string;
  newPassword: string;
  now?: Date;
}

/**
 * Consume a single-use `set_password` token atomically, set the user's credential password using
 * Better Auth's configured password hasher, and record an insert-only audit entry.
 */
export async function completeSetPasswordToken(
  db: Executor = getDb(),
  auth: Auth = getAuth(),
  options: CompleteSetPasswordOptions,
): Promise<{ userId: string }> {
  const token = options.token.trim();
  if (!token) {
    throw new InvalidSetPasswordTokenError("This set-password link is missing or invalid.");
  }
  if (
    options.newPassword.length < PASSWORD_POLICY.minLength ||
    options.newPassword.length > PASSWORD_POLICY.maxLength
  ) {
    throw new RangeError(
      `Password must be between ${PASSWORD_POLICY.minLength} and ${PASSWORD_POLICY.maxLength} characters.`,
    );
  }

  const now = options.now ?? new Date();
  const tokenHash = hashOneTimeToken(token);
  const ctx = await auth.$context;
  const passwordHash = await ctx.password.hash(options.newPassword);

  const [consumed] = await db
    .update(schema.activationToken)
    .set({ usedAt: now })
    .where(
      and(
        eq(schema.activationToken.tokenHash, tokenHash),
        eq(schema.activationToken.purpose, "set_password"),
        isNull(schema.activationToken.usedAt),
        gt(schema.activationToken.expiresAt, now),
      ),
    )
    .returning({ userId: schema.activationToken.userId });

  if (!consumed?.userId) {
    throw new InvalidSetPasswordTokenError(
      "This set-password link is invalid, expired, or has already been used.",
    );
  }

  const userId = consumed.userId;
  const [owner] = await db
    .select({ status: schema.user.status })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1);

  if (!owner || owner.status !== "active") {
    throw new InvalidSetPasswordTokenError("This account is not active.");
  }

  await db
    .insert(schema.account)
    .values({
      userId,
      accountId: userId,
      providerId: "credential",
      password: passwordHash,
    })
    .onConflictDoUpdate({
      target: [schema.account.providerId, schema.account.accountId],
      set: { password: sql`excluded.password` },
    });

  await writeAudit(
    {
      actor: { kind: "user", userId },
      action: "auth.password_set",
      entityType: "user",
      entityId: userId,
      meta: { source: "set_password_token" },
    },
    db,
  );

  return { userId };
}
