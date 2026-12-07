"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { z } from "zod";

import {
  completeSetPasswordToken,
  consumeReauthAttempt,
  getActiveGrantsForUser,
  getAuth,
  InvalidSetPasswordTokenError,
  isAuthRateLimitError,
  isInvalidResetTokenError,
  isMfaSatisfied,
  PASSWORD_POLICY,
  readAuthErrorCode,
  recordMfaEnrolled,
  recordSessionReauth,
} from "@campus-msot/core/auth";
import { registerAction } from "@campus-msot/core/authz";
import { createLogger } from "@campus-msot/core/log";
import { sanitizeNextPath } from "@campus-msot/core/url";

import { getCurrentSession, getCurrentSessionWithMfa } from "@/lib/auth";
import { parseForm, type FieldErrors, type FormState } from "@/lib/form-state";
import { zoneHomeForRoles } from "@/lib/routes";

const log = createLogger({ name: "web-auth" });

for (const key of [
  "auth.login",
  "auth.logout",
  "auth.forgot_password",
  "auth.reset_password",
  "auth.set_password",
  "auth.mfa_enable",
  "auth.mfa_verify_setup",
  "auth.mfa_verify_login",
  "auth.reauth",
] as const) {
  registerAction({ key, module: "auth", audited: false, kind: "action" });
}

const passwordRule = z
  .string()
  .min(
    PASSWORD_POLICY.minLength,
    `Password must be at least ${PASSWORD_POLICY.minLength} characters.`,
  )
  .max(
    PASSWORD_POLICY.maxLength,
    `Password must be at most ${PASSWORD_POLICY.maxLength} characters.`,
  );

const loginSchema = z.object({
  email: z.string().trim().pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password."),
  next: z.string().optional(),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().pipe(z.email("Enter a valid email address.")),
});

const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(1, "This reset link is missing or invalid."),
    newPassword: passwordRule,
    confirmPassword: z.string().min(1, "Confirm your new password."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

const setPasswordSchema = z
  .object({
    token: z.string().trim().min(1, "This set-password link is missing or invalid."),
    newPassword: passwordRule,
    confirmPassword: z.string().min(1, "Confirm your password."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

const enableTotpSchema = z.object({
  password: z.string().min(1, "Enter your current password."),
});

const verifyTotpSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((value) => value.replaceAll(/\s+/g, ""))
    .refine(
      (value) => /^\d{6}$/.test(value),
      "Enter the 6-digit code from your authenticator app.",
    ),
});

const verifyMfaLoginSchema = z
  .object({
    method: z.enum(["totp", "backup"]).default("totp"),
    code: z.string().trim().optional(),
    next: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    const raw = (data.code ?? "").replaceAll(/\s+/g, "");
    if (data.method === "backup") {
      if (raw.length < 4 || raw.length > 32) {
        ctx.addIssue({
          code: "custom",
          path: ["code"],
          message: "Enter one of your recovery backup codes.",
        });
      }
      return;
    }
    if (!/^\d{6}$/.test(raw)) {
      ctx.addIssue({
        code: "custom",
        path: ["code"],
        message: "Enter the 6-digit code from your authenticator app.",
      });
    }
  });

const reauthSchema = z
  .object({
    method: z.enum(["password", "totp"]).default("password"),
    password: z.string().optional(),
    code: z.string().optional(),
    next: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.method === "totp") {
      const normalized = (data.code ?? "").trim().replaceAll(/\s+/g, "");
      if (!/^\d{6}$/.test(normalized)) {
        ctx.addIssue({
          code: "custom",
          path: ["code"],
          message: "Enter the 6-digit code from your authenticator app.",
        });
      }
      return;
    }
    if (!data.password || data.password.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["password"],
        message: "Enter your password.",
      });
    }
  });

export type EnableTotpState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors: FieldErrors; values: Record<string, string> }
  | {
      status: "ready";
      totpURI: string;
      manualSecret: string;
      backupCodes: string[];
      qrSize: number;
      qrPath: string;
    };

function buildQrSvgPath(uri: string): { size: number; path: string } {
  const qr = QRCode.create(uri, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const parts: string[] = [];
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (qr.modules.get(row, col)) {
        parts.push(`M${col},${row}h1v1h-1z`);
      }
    }
  }
  return { size: size + 2, path: parts.join("") };
}

function safeDestinationAfterAuth(
  rawNext: string | undefined,
  excluded: readonly string[],
): string {
  const safe = sanitizeNextPath(rawNext);
  return excluded.includes(safe) ? "/" : safe;
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(loginSchema, formData);
  if (!parsed.ok) return parsed.state;

  const email = parsed.data.email.toLowerCase();
  const safeNext = sanitizeNextPath(parsed.data.next);

  let twoFactorRedirect = false;
  let signedInUser: { id: string; twoFactorEnabled?: boolean | null } | undefined;

  try {
    const result = await getAuth().api.signInEmail({
      body: { email, password: parsed.data.password },
      headers: await headers(),
    });
    if (result && typeof result === "object") {
      if ("twoFactorRedirect" in result && result.twoFactorRedirect === true) {
        twoFactorRedirect = true;
      }
      if ("user" in result && result.user && typeof result.user === "object") {
        signedInUser = result.user;
      }
    }
  } catch (error) {
    if (isAuthRateLimitError(error)) {
      return {
        status: "error",
        message: "Too many sign-in attempts. Please wait and try again later.",
        fieldErrors: {},
        values: { email: parsed.data.email, next: safeNext },
      };
    }
    return {
      status: "error",
      message: "Invalid email or password",
      fieldErrors: {},
      values: { email: parsed.data.email, next: safeNext },
    };
  }

  if (twoFactorRedirect) {
    const query = safeNext !== "/" ? `?next=${encodeURIComponent(safeNext)}` : "";
    redirect(`/mfa/verify${query}`);
  }

  let destination = safeNext;
  if (signedInUser) {
    const grants = await getActiveGrantsForUser(undefined, signedInUser.id);
    if (
      !isMfaSatisfied({
        twoFactorEnabled: signedInUser.twoFactorEnabled === true,
        grants,
      })
    ) {
      redirect("/mfa/setup");
    }
    // No explicit `next`: land on the viewer's zone home (/hq, /admin or /app).
    if (safeNext === "/") destination = zoneHomeForRoles(grants.map((g) => g.role));
  }

  redirect(destination);
}

export async function logoutAction(): Promise<void> {
  try {
    await getAuth().api.signOut({ headers: await headers() });
  } catch (error) {
    log.warn(
      {
        event: "auth.sign_out_error",
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "sign out failed",
    );
  }
  redirect("/login?loggedOut=1");
}

export async function forgotPasswordAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(forgotPasswordSchema, formData);
  if (!parsed.ok) return parsed.state;

  const email = parsed.data.email.toLowerCase();

  try {
    await getAuth().api.requestPasswordReset({
      body: { email },
      headers: await headers(),
    });
  } catch (error) {
    if (isAuthRateLimitError(error)) {
      return {
        status: "error",
        message: "Too many password reset requests. Please wait and try again later.",
        fieldErrors: {},
        values: { email: parsed.data.email },
      };
    }
    log.error(
      {
        event: "auth.forgot_password_error",
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "password reset request failed",
    );
  }

  return {
    status: "success",
    message:
      "If an account exists for that email address, we have sent password reset instructions. The link expires in 30 minutes.",
  };
}

export async function resetPasswordAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(resetPasswordSchema, formData, { redact: ["confirmPassword"] });
  if (!parsed.ok) return parsed.state;

  try {
    await getAuth().api.resetPassword({
      body: { token: parsed.data.token, newPassword: parsed.data.newPassword },
      headers: await headers(),
    });
  } catch (error) {
    if (isInvalidResetTokenError(error)) {
      return {
        status: "error",
        message: "This password reset link is invalid or has expired.",
        fieldErrors: {},
        values: {},
      };
    }
    return {
      status: "error",
      message: "Unable to reset password. Please request a new reset link and try again.",
      fieldErrors: {},
      values: {},
    };
  }

  redirect("/login?reset=1");
}

export async function setPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(setPasswordSchema, formData, { redact: ["confirmPassword"] });
  if (!parsed.ok) return parsed.state;

  try {
    await completeSetPasswordToken(undefined, getAuth(), {
      token: parsed.data.token,
      newPassword: parsed.data.newPassword,
    });
  } catch (error) {
    if (error instanceof InvalidSetPasswordTokenError) {
      return {
        status: "error",
        message: error.message,
        fieldErrors: {},
        values: {},
      };
    }
    log.error(
      {
        event: "auth.set_password_error",
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "set password failed",
    );
    return {
      status: "error",
      message: "Unable to set password. Ask an administrator to issue a new setup link.",
      fieldErrors: {},
      values: {},
    };
  }

  redirect("/login?passwordSet=1");
}

export async function enableTotpAction(
  _prev: EnableTotpState,
  formData: FormData,
): Promise<EnableTotpState> {
  const session = await getCurrentSession();
  if (!session) redirect("/login?next=%2Fmfa%2Fsetup");

  const parsed = parseForm(enableTotpSchema, formData);
  if (!parsed.ok) {
    return {
      status: "error",
      message:
        parsed.state.status === "error" ? parsed.state.message : "Enter your current password.",
      fieldErrors: parsed.state.status === "error" ? parsed.state.fieldErrors : {},
      values: {},
    };
  }

  let totpURI: string | undefined;
  let backupCodes: string[] = [];
  let alreadyEnabled = false;
  let unauthorized = false;

  try {
    const result = await getAuth().api.enableTwoFactor({
      body: { password: parsed.data.password, method: "totp" },
      headers: await headers(),
    });
    if (result && typeof result === "object") {
      if ("totpURI" in result && typeof result.totpURI === "string") {
        totpURI = result.totpURI;
      }
      if ("backupCodes" in result && Array.isArray(result.backupCodes)) {
        backupCodes = result.backupCodes.filter((c): c is string => typeof c === "string");
      }
    }
  } catch (error) {
    const code = readAuthErrorCode(error);
    if (code === "INVALID_PASSWORD") {
      return {
        status: "error",
        message: "Incorrect password.",
        fieldErrors: { password: ["Incorrect password."] },
        values: {},
      };
    }
    if (code === "TOTP_ALREADY_ENABLED") {
      alreadyEnabled = true;
    } else if (code === "UNAUTHORIZED") {
      unauthorized = true;
    } else {
      log.error(
        {
          event: "auth.mfa_enable_error",
          code: code ?? null,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "enable two-factor failed",
      );
      return {
        status: "error",
        message: "Unable to generate authenticator setup key. Please try again.",
        fieldErrors: {},
        values: {},
      };
    }
  }

  if (unauthorized) redirect("/login?next=%2Fmfa%2Fsetup");
  if (alreadyEnabled) redirect("/");
  if (!totpURI) {
    return {
      status: "error",
      message: "Authenticator setup URI was not returned. Please try again.",
      fieldErrors: {},
      values: {},
    };
  }

  const manualSecret = new URL(totpURI).searchParams.get("secret") ?? "";
  const qr = buildQrSvgPath(totpURI);
  return {
    status: "ready",
    totpURI,
    manualSecret,
    backupCodes,
    qrSize: qr.size,
    qrPath: qr.path,
  };
}

export async function verifyTotpSetupAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await getCurrentSession();
  if (!session) redirect("/login?next=%2Fmfa%2Fsetup");

  const parsed = parseForm(verifyTotpSchema, formData);
  if (!parsed.ok) return parsed.state;

  try {
    await getAuth().api.verifyTOTP({
      body: { code: parsed.data.code, trustDevice: false },
      headers: await headers(),
    });
  } catch (error) {
    const code = readAuthErrorCode(error);
    if (code === "TOTP_NOT_ENABLED") {
      return {
        status: "error",
        message: "Authenticator setup is not active. Reload the page and start setup again.",
        fieldErrors: {},
        values: {},
      };
    }
    if (code === "INVALID_CODE") {
      return {
        status: "error",
        message: "That verification code is invalid or expired.",
        fieldErrors: { code: ["Enter the current 6-digit code from your authenticator app."] },
        values: {},
      };
    }
    log.warn(
      {
        event: "auth.mfa_verify_setup_error",
        code: code ?? null,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "verify TOTP setup failed",
    );
    return {
      status: "error",
      message: "Unable to verify authenticator code. Please try again.",
      fieldErrors: {},
      values: {},
    };
  }

  await recordMfaEnrolled(session.user.id);
  redirect("/");
}

export async function verifyMfaLoginAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(verifyMfaLoginSchema, formData);
  if (!parsed.ok) return parsed.state;

  const safeNext = safeDestinationAfterAuth(parsed.data.next, ["/login", "/mfa/verify"]);
  const normalizedCode = (parsed.data.code ?? "").trim().replaceAll(/\s+/g, "");
  const reqHeaders = await headers();
  let verifiedUserId: string | undefined;

  try {
    const result =
      parsed.data.method === "backup"
        ? await getAuth().api.verifyBackupCode({
            body: { code: normalizedCode, trustDevice: false },
            headers: reqHeaders,
          })
        : await getAuth().api.verifyTOTP({
            body: { code: normalizedCode, trustDevice: false },
            headers: reqHeaders,
          });
    verifiedUserId = result.user.id;
  } catch (error) {
    const code = readAuthErrorCode(error);
    const values = { method: parsed.data.method, next: safeNext };
    if (code === "INVALID_TWO_FACTOR_COOKIE") {
      return {
        status: "error",
        message: "Your verification session has expired. Please sign in again.",
        fieldErrors: {},
        values,
      };
    }
    if (
      code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE" ||
      code === "ACCOUNT_TEMPORARILY_LOCKED" ||
      isAuthRateLimitError(error)
    ) {
      return {
        status: "error",
        message: "Too many failed verification attempts. Please sign in again later.",
        fieldErrors: {},
        values,
      };
    }
    return {
      status: "error",
      message:
        parsed.data.method === "backup"
          ? "That recovery backup code is invalid."
          : "That verification code is invalid or expired.",
      fieldErrors: {
        code: [
          parsed.data.method === "backup"
            ? "Invalid recovery backup code."
            : "Enter the current 6-digit code from your authenticator app.",
        ],
      },
      values,
    };
  }

  if (safeNext === "/" && verifiedUserId) {
    const grants = await getActiveGrantsForUser(undefined, verifiedUserId);
    redirect(zoneHomeForRoles(grants.map((g) => g.role)));
  }
  redirect(safeNext);
}

export async function reauthAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await getCurrentSessionWithMfa();
  if (!ctx) redirect("/login");
  if (!ctx.mfaSatisfied) redirect("/mfa/setup");

  const parsed = parseForm(reauthSchema, formData);
  if (!parsed.ok) return parsed.state;

  const safeNext = safeDestinationAfterAuth(parsed.data.next, ["/login", "/reauth"]);
  const values = { method: parsed.data.method, next: safeNext };

  const limit = await consumeReauthAttempt(ctx.session.user.id);
  if (!limit.allowed) {
    return {
      status: "error",
      message: "Too many re-authentication attempts. Please wait and try again later.",
      fieldErrors: {},
      values,
    };
  }

  if (parsed.data.method === "totp" && ctx.session.user.twoFactorEnabled !== true) {
    return {
      status: "error",
      message: "Authenticator verification is not enabled on this account. Use your password.",
      fieldErrors: {},
      values: { method: "password", next: safeNext },
    };
  }

  const reqHeaders = await headers();

  try {
    if (parsed.data.method === "totp") {
      const normalizedCode = (parsed.data.code ?? "").trim().replaceAll(/\s+/g, "");
      await getAuth().api.verifyTOTP({
        body: { code: normalizedCode, trustDevice: false },
        headers: reqHeaders,
      });
    } else {
      await getAuth().api.verifyPassword({
        body: { password: parsed.data.password ?? "" },
        headers: reqHeaders,
      });
    }
  } catch (error) {
    if (isAuthRateLimitError(error)) {
      return {
        status: "error",
        message: "Too many re-authentication attempts. Please wait and try again later.",
        fieldErrors: {},
        values,
      };
    }
    if (parsed.data.method === "totp") {
      return {
        status: "error",
        message: "That authenticator code is invalid or expired.",
        fieldErrors: { code: ["Invalid or expired 6-digit code."] },
        values,
      };
    }
    return {
      status: "error",
      message: "Incorrect password.",
      fieldErrors: { password: ["Incorrect password."] },
      values,
    };
  }

  await recordSessionReauth(undefined, ctx.session.session.id);
  redirect(safeNext);
}
