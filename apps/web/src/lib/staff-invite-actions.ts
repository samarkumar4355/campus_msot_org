"use server";

// Staff invitation acceptance (Prompt 7.3 step 3; plan.md §10.1 item 5). Public: the token is the
// credential. Sets the password, activates the account (the grant made at invite time becomes usable),
// signs the person in, and sends them to TOTP enrolment when HQ requires it for campus admins.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  acceptStaffInvite,
  getAuth,
  InvalidStaffInviteError,
  PASSWORD_POLICY,
} from "@campus-msot/core/auth";
import {
  can,
  ForbiddenError,
  type ActionHandlerArgs,
  type Decision,
  type Viewer,
} from "@campus-msot/core/authz";
import { getSetting } from "@campus-msot/core/settings";

import { webAction } from "@/lib/action";
import { parseForm, type FormState } from "@/lib/form-state";

const acceptSchema = z
  .object({
    token: z.string().trim().min(1, "This invitation link is missing or invalid."),
    name: z.string().trim().min(1, "Enter your name.").max(200, "Use at most 200 characters."),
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

function publicPolicy(viewer: Viewer): { decision: Decision } {
  const decision = can(viewer, "public:read");
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  return { decision };
}

export const acceptStaffInviteAction = webAction(
  {
    key: "auth.staff_invite_accept",
    module: "auth",
    allowAnonymous: true,
    policy: publicPolicy,
    // Only a successful accept is audited: an invalid token throws, so the transaction (and the
    // audit row) rolls back and anonymous probing cannot flood the audit log.
    audit: {
      action: "role.invite_accepted",
      entityType: "user",
      entityId: ({ result }) => result.userId,
      campusId: () => null,
      meta: ({ result }) => ({ mfaRequired: result.mfaRequired }),
    },
  },
  acceptSchema,
  async ({
    input,
    tx,
  }: ActionHandlerArgs<z.output<typeof acceptSchema>, { decision: Decision }>) => {
    const accepted = await acceptStaffInvite(tx, {
      token: input.token,
      name: input.name,
      newPassword: input.newPassword,
    });
    const mfaRequired = await getSetting(tx, "security.requireMfaForCampusAdmins");
    return { ...accepted, mfaRequired };
  },
);

export async function acceptStaffInviteFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(acceptSchema, formData, { redact: ["confirmPassword"] });
  if (!parsed.ok) return parsed.state;

  let result: Awaited<ReturnType<typeof acceptStaffInviteAction>>;
  try {
    result = await acceptStaffInviteAction(parsed.data);
  } catch (error) {
    if (error instanceof InvalidStaffInviteError) {
      return { status: "error", message: error.message, fieldErrors: {}, values: {} };
    }
    throw error;
  }

  // The accept transaction has committed. Create the session through Better Auth's documented
  // sign-in API; if that fails (e.g. a rate limit), the account is active: send to /login.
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
  if (!signedIn) redirect("/login?invited=1");
  redirect(result.mfaRequired ? "/mfa/setup?required=campus-admin" : "/admin");
}
