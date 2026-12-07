import Link from "next/link";

import { ResetPasswordForm } from "./reset-password-form";

import type { Metadata } from "next";

import { buttonClasses } from "@/components/ui/button";
import { AlertTriangleIcon } from "@/components/ui/icons";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Reset password",
  robots: { index: false, follow: false },
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  await enforceSuperAdminMfaSetup();
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token.trim() : "";

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-card border border-border-subtle bg-surface-raised p-6 shadow-raised">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Reset password</h1>
        <p className="text-sm text-text-muted">
          Choose a new password of at least 10 characters. Resetting signs out all active sessions.
        </p>
      </div>

      {token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-control border border-danger-border bg-danger-bg p-3 text-sm text-danger-fg"
        >
          <p className="flex items-start gap-2 font-medium">
            <AlertTriangleIcon className="mt-0.5" />
            This password reset link is missing or invalid.
          </p>
          <Link href="/forgot-password" className={buttonClasses("secondary", "sm", "self-start")}>
            Request a new reset link
          </Link>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-muted">
        <Link href="/forgot-password" className="text-accent-text underline">
          Request a new reset link
        </Link>
        <Link href="/login" className="text-accent-text underline">
          Back to sign in
        </Link>
      </div>
    </section>
  );
}
