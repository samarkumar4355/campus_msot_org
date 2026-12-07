"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  ActivationRateLimitError,
  extractClientIp,
  getAuth,
  PASSWORD_POLICY,
  requestStudentActivation,
  verifyStudentActivation,
} from "@campus-msot/core/auth";
import { auditActorFromViewer, can, ForbiddenError } from "@campus-msot/core/authz";

import { webAction } from "@/lib/action";
import { parseForm, type FormState } from "@/lib/form-state";

const activationRequestSchema = z.object({
  email: z.string().trim().pipe(z.email("Enter a valid email address.")),
});

const activationVerifySchema = z
  .object({
    token: z.string().trim().min(1, "This activation link is missing or invalid."),
    rollNo: z.string().trim().min(1, "Enter your roll number.").max(40, "Roll number is too long."),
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
    confirmPassword: z.string().min(1, "Confirm your password."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const requestActivationAction = webAction(
  {
    key: "auth.activation_request",
    module: "activation",
    allowAnonymous: true,
    policy: (viewer) => {
      const decision = can(viewer, "public:read");
      if (!decision.allowed) {
        throw new ForbiddenError(decision.message, decision.reason);
      }
      return { decision };
    },
  },
  activationRequestSchema,
  async ({ input, tx, viewer, headers: reqHeaders, requestId }) => {
    const ip = extractClientIp(reqHeaders);
    const userAgent = reqHeaders?.get("user-agent") ?? null;
    const reqId = requestId ?? reqHeaders?.get("x-request-id") ?? null;

    return requestStudentActivation(tx, {
      email: input.email,
      ip,
      userAgent,
      requestId: reqId,
      actor: auditActorFromViewer(viewer),
    });
  },
);

export async function requestActivationFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(activationRequestSchema, formData);
  if (!parsed.ok) return parsed.state;

  try {
    const result = await requestActivationAction(parsed.data);
    return {
      status: "success",
      message: result.message,
    };
  } catch (error) {
    if (error instanceof ActivationRateLimitError) {
      return {
        status: "error",
        message: "Too many activation requests. Please wait and try again later.",
        fieldErrors: {},
        values: { email: parsed.data.email },
      };
    }
    throw error;
  }
}

export const verifyActivationAction = webAction(
  {
    key: "auth.activation_verify",
    module: "activation",
    allowAnonymous: true,
    policy: (viewer) => {
      const decision = can(viewer, "public:read");
      if (!decision.allowed) {
        throw new ForbiddenError(decision.message, decision.reason);
      }
      return { decision };
    },
  },
  activationVerifySchema,
  async ({ input, tx, headers: reqHeaders, requestId }) => {
    const ip = extractClientIp(reqHeaders);
    const userAgent = reqHeaders?.get("user-agent") ?? null;
    const reqId = requestId ?? reqHeaders?.get("x-request-id") ?? null;

    return verifyStudentActivation(tx, {
      token: input.token,
      rollNo: input.rollNo,
      newPassword: input.newPassword,
      ip,
      userAgent,
      requestId: reqId,
    });
  },
);

export async function verifyActivationFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(activationVerifySchema, formData, { redact: ["confirmPassword"] });
  if (!parsed.ok) return parsed.state;

  const result = await verifyActivationAction(parsed.data);
  if (result.status !== "verified") {
    const message =
      result.reason === "wrong_roll_no"
        ? "Verification failed. Check your roll number and try again."
        : "This activation link is invalid, expired, or has already been used.";
    return {
      status: "error",
      message,
      fieldErrors: {},
      values: {},
    };
  }

  // The activation transaction has committed; create the session through Better Auth's documented
  // sign-in API. If that fails (e.g. the login rate limit), the account is active: send to /login.
  let signedIn = false;
  try {
    await getAuth().api.signInEmail({
      body: { email: result.email, password: parsed.data.newPassword },
      headers: await headers(),
    });
    signedIn = true;
  } catch {
    signedIn = false;
  }
  if (!signedIn) redirect("/login?activated=1");

  // A newly activated student completes the required profile first (plan.md §6.3, AC-AUTH-03).
  redirect("/app/onboarding");
}
