"use server";

// Session management and password change for /app/me/settings (Prompt 6.4, plan.md §6.4, §10.1
// item 2). Every mutation goes through `action()` (via `webAction`) and is audited. The user id is
// always the server-side viewer's; a session id belonging to someone else is answered with 404.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { writeAudit } from "@campus-msot/core/audit";
import {
  consumeReauthAttempt,
  FreshAuthRequiredError,
  getAuth,
  isAuthRateLimitError,
  isFreshAuth,
  listOwnSessions,
  PASSWORD_POLICY,
  readAuthErrorCode,
  revokeAllSessionsForUser,
  revokeOwnSession,
} from "@campus-msot/core/auth";
import {
  auditActorFromViewer,
  can,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  type Viewer,
} from "@campus-msot/core/authz";

import { webAction } from "@/lib/action";
import { parseForm, type FormState } from "@/lib/form-state";

const SETTINGS_PATH = "/app/me/settings";

interface OwnSessionPolicy {
  readonly userId: string;
  readonly currentSessionId: string;
}

function requireOwnSessionPolicy(
  viewer: Viewer,
  action: "auth:session_revoke_own",
): OwnSessionPolicy {
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const decision = can(viewer, action, { targetUserId: viewer.userId });
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  return { userId: viewer.userId, currentSessionId: viewer.session.id };
}

// ── Revoke one session ──────────────────────────────────────────────────────────────────────────

const revokeOneSchema = z.object({ sessionId: z.uuid() });

export const revokeOwnSessionAction = webAction<
  typeof revokeOneSchema,
  OwnSessionPolicy,
  { revoked: number; current: boolean }
>(
  {
    key: "auth.session_revoke",
    module: "auth",
    policy: (viewer) => requireOwnSessionPolicy(viewer, "auth:session_revoke_own"),
    audit: {
      action: "auth.sessions_revoked",
      entityType: "user",
      entityId: ({ policy }) => policy.userId,
      meta: ({ input, result }) => ({
        scope: "one",
        sessionId: input.sessionId,
        revoked: result.revoked,
      }),
    },
  },
  revokeOneSchema,
  async ({ input, tx, policy }) => {
    const removed = await revokeOwnSession(tx, policy.userId, input.sessionId);
    // Missing and foreign session ids look the same: 404 (no cross-user probing).
    if (!removed) throw new NotFoundError("That session was not found.");
    return { revoked: 1, current: input.sessionId === policy.currentSessionId };
  },
);

export async function revokeSessionFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(revokeOneSchema, formData);
  if (!parsed.ok) return parsed.state;
  let current = false;
  try {
    current = (await revokeOwnSessionAction(parsed.data)).current;
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { status: "error", message: error.message, fieldErrors: {}, values: {} };
    }
    throw error;
  }
  if (current) redirect("/login?loggedOut=1");
  redirect(`${SETTINGS_PATH}?revoked=1`);
}

// ── Sign out everywhere ─────────────────────────────────────────────────────────────────────────

const revokeAllSchema = z.object({});

export const revokeAllSessionsAction = webAction<
  typeof revokeAllSchema,
  OwnSessionPolicy,
  { revoked: number }
>(
  {
    key: "auth.sessions_revoke_all",
    module: "auth",
    policy: (viewer) => requireOwnSessionPolicy(viewer, "auth:session_revoke_own"),
    audit: {
      action: "auth.sessions_revoked",
      entityType: "user",
      entityId: ({ policy }) => policy.userId,
      meta: ({ result }) => ({ scope: "all", revoked: result.revoked }),
    },
  },
  revokeAllSchema,
  async ({ tx, policy }) => ({ revoked: await revokeAllSessionsForUser(tx, policy.userId) }),
);

export async function signOutEverywhereFormAction(): Promise<void> {
  await revokeAllSessionsAction({});
  redirect("/login?loggedOut=1");
}

// ── Change password ─────────────────────────────────────────────────────────────────────────────

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: z
      .string()
      .min(
        PASSWORD_POLICY.minLength,
        `Password must be at least ${PASSWORD_POLICY.minLength} characters.`,
      )
      .max(
        PASSWORD_POLICY.maxLength,
        `Password must be at most ${PASSWORD_POLICY.maxLength} characters.`,
      ),
    confirmPassword: z.string().min(1, "Confirm your new password."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ["newPassword"],
    message: "Choose a password different from your current one.",
  });

class ChangePasswordError extends Error {
  override name = "ChangePasswordError";
}

export const changePasswordAction = webAction<
  typeof changePasswordSchema,
  OwnSessionPolicy,
  { otherSessionsRevoked: number }
>(
  {
    key: "auth.password_change",
    module: "auth",
    policy: (viewer) => {
      const ctx = requireOwnSessionPolicy(viewer, "auth:session_revoke_own");
      // plan.md §10.1 item 3: sign-in or /reauth within the last 15 minutes.
      if (!viewer.authenticated || !isFreshAuth(viewer.session, 15)) {
        throw new FreshAuthRequiredError(15);
      }
      return ctx;
    },
    audit: {
      action: "auth.password_changed",
      entityType: "user",
      entityId: ({ policy }) => policy.userId,
      meta: ({ result }) => ({ otherSessionsRevoked: result.otherSessionsRevoked }),
    },
  },
  changePasswordSchema,
  async ({ input, tx, policy, viewer, headers: reqHeaders, requestId }) => {
    const attempt = await consumeReauthAttempt(policy.userId, tx);
    if (!attempt.allowed) {
      throw new ChangePasswordError("Too many attempts. Please wait and try again later.");
    }
    const before = await listOwnSessions(tx, policy.userId);
    try {
      // Documented server API: verifies the current password, re-hashes, and with
      // revokeOtherSessions replaces every session with a fresh one for this device.
      await getAuth().api.changePassword({
        body: {
          currentPassword: input.currentPassword,
          newPassword: input.newPassword,
          revokeOtherSessions: true,
        },
        headers: reqHeaders ?? (await headers()),
      });
    } catch (error) {
      if (isAuthRateLimitError(error)) {
        throw new ChangePasswordError("Too many attempts. Please wait and try again later.");
      }
      const code = readAuthErrorCode(error);
      if (code === "INVALID_PASSWORD") {
        throw new ChangePasswordError("Your current password is incorrect.");
      }
      throw error;
    }
    const otherSessionsRevoked = Math.max(0, before.length - 1);
    await writeAudit(
      {
        actor: auditActorFromViewer(viewer),
        action: "auth.sessions_revoked",
        entityType: "user",
        entityId: policy.userId,
        meta: { scope: "others", reason: "password_change", revoked: otherSessionsRevoked },
        requestId: requestId ?? null,
      },
      tx,
    );
    return { otherSessionsRevoked };
  },
);

export async function changePasswordFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(changePasswordSchema, formData, { redact: ["confirmPassword"] });
  if (!parsed.ok) return parsed.state;
  try {
    await changePasswordAction(parsed.data);
  } catch (error) {
    if (error instanceof FreshAuthRequiredError) {
      redirect(`/reauth?next=${encodeURIComponent(SETTINGS_PATH)}`);
    }
    if (error instanceof ChangePasswordError) {
      return { status: "error", message: error.message, fieldErrors: {}, values: {} };
    }
    throw error;
  }
  redirect(`${SETTINGS_PATH}?passwordChanged=1`);
}
