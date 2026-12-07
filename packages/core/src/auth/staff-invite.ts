// Staff invitation tokens (plan.md §10.1 item 5; Prompt 7.3). A staff invite is an
// `activation_token` with purpose `staff_invite`, 7-day expiry, stored as a SHA-256 hash. The invited
// user exists with status `disabled` (no sign-in, no password reset) until the invite is accepted.
import { randomBytes } from "node:crypto";

import { and, eq, gt, isNull, sql } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import { matchesAllowedEmailDomain } from "./activation";
import { hashOneTimeToken } from "./bootstrap";
import { getAuth, type Auth } from "./instance";
import { PASSWORD_POLICY, STAFF_INVITE_POLICY } from "./policy";

export class InvalidStaffInviteError extends Error {
  override name = "InvalidStaffInviteError";
}

/**
 * Issue a fresh staff-invite token for `userId`, invalidating any earlier unused one. Returns the
 * raw token (only its hash is stored); the caller builds the link and emails it.
 */
export async function issueStaffInviteToken(
  db: Executor,
  userId: string,
  now: Date = new Date(),
): Promise<{ rawToken: string; expiresAt: Date }> {
  await db
    .update(schema.activationToken)
    .set({ usedAt: now })
    .where(
      and(
        eq(schema.activationToken.userId, userId),
        eq(schema.activationToken.purpose, "staff_invite"),
        isNull(schema.activationToken.usedAt),
      ),
    );
  const rawToken = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + STAFF_INVITE_POLICY.expiresInMs);
  await db.insert(schema.activationToken).values({
    purpose: "staff_invite",
    tokenHash: hashOneTimeToken(rawToken),
    userId,
    expiresAt,
  });
  return { rawToken, expiresAt };
}

/** Kill every unused staff-invite link of `userId` (e.g. when the grant is revoked). */
export async function revokeStaffInviteTokens(
  db: Executor,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const rows = await db
    .update(schema.activationToken)
    .set({ usedAt: now })
    .where(
      and(
        eq(schema.activationToken.userId, userId),
        eq(schema.activationToken.purpose, "staff_invite"),
        isNull(schema.activationToken.usedAt),
      ),
    )
    .returning({ id: schema.activationToken.id });
  return rows.length;
}

export interface StaffInviteDetails {
  readonly userId: string;
  readonly email: string;
  readonly name: string;
  readonly campusLabel: string;
  readonly title: string;
  readonly expiresAt: Date;
}

async function findLiveInvite(
  db: Executor,
  rawToken: string,
  now: Date,
): Promise<(StaffInviteDetails & { tokenId: string }) | null> {
  const token = rawToken.trim();
  if (!token) return null;
  const [row] = await db
    .select({
      tokenId: schema.activationToken.id,
      userId: schema.user.id,
      email: schema.user.email,
      name: schema.user.name,
      expiresAt: schema.activationToken.expiresAt,
      campusName: schema.campus.name,
      campusDisplayLabel: schema.campus.displayLabel,
      title: schema.roleAssignment.title,
    })
    .from(schema.activationToken)
    .innerJoin(schema.user, eq(schema.user.id, schema.activationToken.userId))
    // The invite is only live while its campus-admin grant is (a revoked grant withdraws it).
    .innerJoin(
      schema.roleAssignment,
      and(
        eq(schema.roleAssignment.userId, schema.user.id),
        eq(schema.roleAssignment.role, "campus_admin"),
        isNull(schema.roleAssignment.revokedAt),
      ),
    )
    .innerJoin(schema.campus, eq(schema.campus.id, schema.roleAssignment.campusId))
    .where(
      and(
        eq(schema.activationToken.tokenHash, hashOneTimeToken(token)),
        eq(schema.activationToken.purpose, "staff_invite"),
        isNull(schema.activationToken.usedAt),
        gt(schema.activationToken.expiresAt, now),
      ),
    )
    .limit(1);
  if (!row) return null;
  return {
    tokenId: row.tokenId,
    userId: row.userId,
    email: row.email,
    name: row.name,
    campusLabel: row.campusDisplayLabel ?? row.campusName,
    title: row.title ?? "other",
    expiresAt: row.expiresAt,
  };
}

/** The invite behind `rawToken` if it is unused, unexpired and its grant is still active. */
export async function getStaffInvite(
  db: Executor = getDb(),
  rawToken: string,
  now: Date = new Date(),
): Promise<StaffInviteDetails | null> {
  const invite = await findLiveInvite(db, rawToken, now);
  if (!invite) return null;
  const { tokenId: _tokenId, ...details } = invite;
  return details;
}

export interface AcceptStaffInviteOptions {
  readonly token: string;
  readonly name: string;
  readonly newPassword: string;
  readonly now?: Date;
}

/**
 * Accept a staff invite inside the caller's transaction: consume the token (single use), set the
 * credential password with Better Auth's hasher, and activate the account (status active, email
 * verified). The campus-admin grant created at invite time becomes usable from here on.
 */
export async function acceptStaffInvite(
  db: Executor,
  options: AcceptStaffInviteOptions,
  auth: Auth = getAuth(),
): Promise<{ userId: string; email: string }> {
  if (
    options.newPassword.length < PASSWORD_POLICY.minLength ||
    options.newPassword.length > PASSWORD_POLICY.maxLength
  ) {
    throw new RangeError(
      `Password must be between ${PASSWORD_POLICY.minLength} and ${PASSWORD_POLICY.maxLength} characters.`,
    );
  }
  const now = options.now ?? new Date();
  const invite = await findLiveInvite(db, options.token, now);
  if (!invite) {
    throw new InvalidStaffInviteError(
      "This invitation link is invalid, has expired, was withdrawn, or has already been used.",
    );
  }
  // Single use, race-safe: only one request can flip used_at.
  const [consumed] = await db
    .update(schema.activationToken)
    .set({ usedAt: now })
    .where(
      and(eq(schema.activationToken.id, invite.tokenId), isNull(schema.activationToken.usedAt)),
    )
    .returning({ id: schema.activationToken.id });
  if (!consumed) {
    throw new InvalidStaffInviteError("This invitation link has already been used.");
  }

  const ctx = await auth.$context;
  const passwordHash = await ctx.password.hash(options.newPassword);
  await db
    .insert(schema.account)
    .values({
      userId: invite.userId,
      accountId: invite.userId,
      providerId: "credential",
      password: passwordHash,
    })
    .onConflictDoUpdate({
      target: [schema.account.providerId, schema.account.accountId],
      set: { password: sql`excluded.password` },
    });
  await db
    .update(schema.user)
    .set({ status: "active", emailVerified: true, name: options.name })
    .where(eq(schema.user.id, invite.userId));
  return { userId: invite.userId, email: invite.email };
}

/** True when `emailDomain` matches an active `staff` row of `allowed_email_domain` (OQ-01). */
export async function isAllowedStaffEmailDomain(
  db: Executor,
  emailDomain: string,
): Promise<boolean> {
  const normalized = emailDomain.trim().toLowerCase();
  if (!normalized) return false;
  const rows = await db
    .select({ domain: schema.allowedEmailDomain.domain })
    .from(schema.allowedEmailDomain)
    .where(
      and(eq(schema.allowedEmailDomain.kind, "staff"), eq(schema.allowedEmailDomain.active, true)),
    );
  return rows.some((row) => matchesAllowedEmailDomain(normalized, row.domain));
}
