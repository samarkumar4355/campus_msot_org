import Link from "next/link";

import { getStaffInvite } from "@campus-msot/core/auth";
import { ADMIN_TITLE_LABELS } from "@campus-msot/core/dal";
import { getSetting } from "@campus-msot/core/settings";

import { AcceptInviteForm } from "./accept-invite-form";

import type { Metadata } from "next";

import { buttonClasses } from "@/components/ui/button";
import { AlertTriangleIcon } from "@/components/ui/icons";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Accept your invitation",
  robots: { index: false, follow: false },
};

/** Staff invitation landing (Prompt 7.3). The token is checked server-side; nothing is consumed yet. */
export default async function StaffAcceptPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  await enforceSuperAdminMfaSetup();
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token.trim() : "";
  const invite = token ? await getStaffInvite(undefined, token) : null;
  const mfaRequired = invite
    ? await getSetting(undefined, "security.requireMfaForCampusAdmins")
    : false;

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-card border border-border-subtle bg-surface-raised p-6 shadow-raised">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Accept your invitation</h1>
        {invite ? (
          <p className="text-sm text-text-muted">
            You have been invited to administer <strong>{invite.campusLabel}</strong> as{" "}
            {ADMIN_TITLE_LABELS[invite.title as keyof typeof ADMIN_TITLE_LABELS] ?? "Other"}. Choose
            a password of at least 10 characters for <strong>{invite.email}</strong>.
            {mfaRequired ? " You will then set up an authenticator app (TOTP)." : ""}
          </p>
        ) : null}
      </div>

      {invite ? (
        <AcceptInviteForm token={token} defaultName={invite.name} />
      ) : (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-control border border-danger-border bg-danger-bg p-3 text-sm text-danger-fg"
        >
          <p className="flex items-start gap-2 font-medium">
            <AlertTriangleIcon className="mt-0.5" />
            This invitation link is missing, invalid, expired, withdrawn, or has already been used.
            Ask Mirai HQ for a new invitation.
          </p>
          <Link href="/login" className={buttonClasses("secondary", "sm", "self-start")}>
            Go to sign in
          </Link>
        </div>
      )}
    </section>
  );
}
