import Link from "next/link";
import { redirect } from "next/navigation";

import { sanitizeNextPath } from "@campus-msot/core/url";

import { LoginForm } from "./login-form";

import type { Metadata } from "next";

import { buttonClasses } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/form";
import { CheckCircleIcon, InfoIcon } from "@/components/ui/icons";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";
import { logoutAction } from "@/lib/auth-actions";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string;
    reset?: string;
    loggedOut?: string;
    passwordSet?: string;
    activated?: string;
  }>;
}) {
  const params = await searchParams;
  const safeNext = sanitizeNextPath(params.next);
  const ctx = await enforceSuperAdminMfaSetup();
  const session = ctx?.session ?? null;

  if (session) {
    if (params.next && safeNext !== "/" && safeNext !== "/login") {
      redirect(safeNext);
    }
    return (
      <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-card border border-border-subtle bg-surface-raised p-6 shadow-raised">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">You are signed in</h1>
          <p className="text-sm text-text-muted">
            Signed in as <span className="font-medium text-foreground">{session.user.email}</span>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/" className={buttonClasses("primary", "md")}>
            Go to home
          </Link>
          <form action={logoutAction}>
            <SubmitButton variant="secondary">Sign out</SubmitButton>
          </form>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-card border border-border-subtle bg-surface-raised p-6 shadow-raised">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Sign in</h1>
        <p className="text-sm text-text-muted">Use your Campus MSOT email and password.</p>
      </div>

      {params.passwordSet === "1" ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-control border border-success-border bg-success-bg p-3 text-sm text-success-fg"
        >
          <CheckCircleIcon className="mt-0.5" />
          <p>
            Your password has been set. Sign in now to enrol your authenticator app and finish
            account setup.
          </p>
        </div>
      ) : null}

      {params.activated === "1" ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-control border border-success-border bg-success-bg p-3 text-sm text-success-fg"
        >
          <CheckCircleIcon className="mt-0.5" />
          <p>Your account is activated. Sign in with your official email and new password.</p>
        </div>
      ) : null}

      {params.reset === "1" ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-control border border-success-border bg-success-bg p-3 text-sm text-success-fg"
        >
          <CheckCircleIcon className="mt-0.5" />
          <p>
            Your password has been reset and all existing sessions were signed out. Sign in with
            your new password.
          </p>
        </div>
      ) : null}

      {params.loggedOut === "1" ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-control border border-info-border bg-info-bg p-3 text-sm text-info-fg"
        >
          <InfoIcon className="mt-0.5" />
          <p>You have been signed out.</p>
        </div>
      ) : null}

      <LoginForm nextPath={safeNext} />
    </section>
  );
}
