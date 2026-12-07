import Link from "next/link";
import { redirect } from "next/navigation";

import { sanitizeNextPath } from "@campus-msot/core/url";

import { MfaVerifyForm } from "./mfa-verify-form";

import type { Metadata } from "next";

import { buttonClasses } from "@/components/ui/button";
import { InfoIcon } from "@/components/ui/icons";
import { enforceSuperAdminMfaSetup, hasTwoFactorChallengeCookie } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Two-factor verification",
  robots: { index: false, follow: false },
};

export default async function MfaVerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const ctx = await enforceSuperAdminMfaSetup();
  if (ctx) {
    redirect("/");
  }

  const params = await searchParams;
  const safeNext = sanitizeNextPath(params.next);
  const destination = safeNext === "/mfa/verify" || safeNext === "/login" ? "/" : safeNext;
  const hasChallenge = await hasTwoFactorChallengeCookie();

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-card border border-border-subtle bg-surface-raised p-6 shadow-raised">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Two-factor verification</h1>
        <p className="text-sm text-text-muted">
          Confirm sign-in using your authenticator app or a recovery backup code.
        </p>
      </div>

      {hasChallenge ? (
        <MfaVerifyForm nextPath={destination} />
      ) : (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-control border border-info-border bg-info-bg p-3 text-sm text-info-fg"
        >
          <p className="flex items-start gap-2 font-medium">
            <InfoIcon className="mt-0.5" />
            No active two-factor challenge was found. Sign in with your email and password first.
          </p>
          <Link href="/login" className={buttonClasses("secondary", "sm", "self-start")}>
            Return to sign in
          </Link>
        </div>
      )}
    </section>
  );
}
