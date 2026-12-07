import Link from "next/link";

import { ForgotPasswordForm } from "./forgot-password-form";

import type { Metadata } from "next";

import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Forgot password",
  robots: { index: false, follow: false },
};

export default async function ForgotPasswordPage() {
  await enforceSuperAdminMfaSetup();

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-card border border-border-subtle bg-surface-raised p-6 shadow-raised">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Forgot password</h1>
        <p className="text-sm text-text-muted">
          Enter your email address and we will send a single-use reset link valid for 30 minutes.
        </p>
      </div>
      <ForgotPasswordForm />
      <p className="text-sm text-text-muted">
        <Link href="/login" className="text-accent-text underline">
          Back to sign in
        </Link>
      </p>
    </section>
  );
}
