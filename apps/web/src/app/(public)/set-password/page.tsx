import Link from "next/link";

import { isSetPasswordTokenValid } from "@campus-msot/core/auth";

import { SetPasswordForm } from "./set-password-form";

import type { Metadata } from "next";

import { buttonClasses } from "@/components/ui/button";
import { AlertTriangleIcon } from "@/components/ui/icons";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Set password",
  robots: { index: false, follow: false },
};

export default async function SetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  await enforceSuperAdminMfaSetup();
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token.trim() : "";
  const validToken = token ? await isSetPasswordTokenValid(undefined, token) : false;

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-card border border-border-subtle bg-surface-raised p-6 shadow-raised">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Set your password</h1>
        <p className="text-sm text-text-muted">
          Choose a password of at least 10 characters for your Campus MSOT account.
        </p>
      </div>

      {validToken ? (
        <SetPasswordForm token={token} />
      ) : (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-control border border-danger-border bg-danger-bg p-3 text-sm text-danger-fg"
        >
          <p className="flex items-start gap-2 font-medium">
            <AlertTriangleIcon className="mt-0.5" />
            This set-password link is missing, invalid, expired, or has already been used.
          </p>
          <Link href="/login" className={buttonClasses("secondary", "sm", "self-start")}>
            Go to sign in
          </Link>
        </div>
      )}
    </section>
  );
}
