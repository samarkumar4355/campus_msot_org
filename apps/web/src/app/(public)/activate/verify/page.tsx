import Link from "next/link";

import { isStudentActivationTokenValid } from "@campus-msot/core/auth";

import { ActivateVerifyForm } from "./activate-verify-form";

import type { Metadata } from "next";

import { buttonClasses } from "@/components/ui/button";
import { AlertTriangleIcon } from "@/components/ui/icons";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Verify student activation",
  robots: { index: false, follow: false },
};

export default async function ActivateVerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  await enforceSuperAdminMfaSetup();
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token.trim() : "";
  const validToken = token ? await isStudentActivationTokenValid(undefined, token) : false;

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-card border border-border-subtle bg-surface-raised p-6 shadow-raised">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Complete student activation</h1>
        <p className="text-sm text-text-muted">
          Enter your roster roll number and choose a password of at least 10 characters.
        </p>
      </div>

      {validToken ? (
        <ActivateVerifyForm token={token} />
      ) : (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-control border border-danger-border bg-danger-bg p-3 text-sm text-danger-fg"
        >
          <p className="flex items-start gap-2 font-medium">
            <AlertTriangleIcon className="mt-0.5" />
            This activation link is missing, invalid, expired, or has already been used.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/activate" className={buttonClasses("secondary", "sm")}>
              Request a new activation link
            </Link>
            <Link href="/login" className={buttonClasses("ghost", "sm")}>
              Back to sign in
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
