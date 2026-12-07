import { redirect } from "next/navigation";

import { getSetting } from "@campus-msot/core/settings";

import { MfaSetupForm } from "./mfa-setup-form";

import type { Metadata } from "next";

import { AlertTriangleIcon } from "@/components/ui/icons";
import { getCurrentSessionWithMfa } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Set up two-factor authentication",
  robots: { index: false, follow: false },
};

export default async function MfaSetupPage() {
  const ctx = await getCurrentSessionWithMfa();
  if (!ctx) {
    redirect("/login?next=%2Fmfa%2Fsetup");
  }
  if (ctx.session.user.twoFactorEnabled === true) {
    redirect("/");
  }
  // Phase 7: HQ may require TOTP for campus admins (security.requireMfaForCampusAdmins).
  const campusAdminRequired =
    ctx.grants.some((grant) => grant.role === "campus_admin") &&
    (await getSetting(undefined, "security.requireMfaForCampusAdmins"));

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-card border border-border-subtle bg-surface-raised p-6 shadow-raised">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Set up two-factor authentication</h1>
        <p className="text-sm text-text-muted">
          Protect your account with time-based one-time passwords (TOTP).
        </p>
      </div>

      {!ctx.mfaSatisfied ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-control border border-warning-border bg-warning-bg p-3 text-sm text-warning-fg"
        >
          <AlertTriangleIcon className="mt-0.5" />
          <p>
            Super Admin accounts must enrol an authenticator app before accessing the rest of Campus
            MSOT.
          </p>
        </div>
      ) : null}

      {ctx.mfaSatisfied && campusAdminRequired ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-control border border-warning-border bg-warning-bg p-3 text-sm text-warning-fg"
        >
          <AlertTriangleIcon className="mt-0.5" />
          <p>
            Mirai HQ requires campus admins to enrol an authenticator app before using the admin
            console.
          </p>
        </div>
      ) : null}

      <MfaSetupForm />
    </section>
  );
}
