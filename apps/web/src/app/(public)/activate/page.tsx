import Link from "next/link";

import { ActivateRequestForm } from "./activate-request-form";

import type { Metadata } from "next";

import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Activate student account",
  robots: { index: false, follow: false },
};

export default async function ActivatePage() {
  await enforceSuperAdminMfaSetup();

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-card border border-border-subtle bg-surface-raised p-6 shadow-raised">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Activate your student account</h1>
        <p className="text-sm text-text-muted">
          Enter your official Mirai student email address to receive a single-use activation link
          valid for 30 minutes.
        </p>
      </div>
      <ActivateRequestForm />
      <p className="text-sm text-text-muted">
        Already activated?{" "}
        <Link href="/login" className="text-accent-text underline">
          Sign in
        </Link>
      </p>
    </section>
  );
}
