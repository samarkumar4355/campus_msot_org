import { redirect } from "next/navigation";

import { sanitizeNextPath } from "@campus-msot/core/url";

import { ReauthForm } from "./reauth-form";

import type { Metadata } from "next";

import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Confirm your identity",
  robots: { index: false, follow: false },
};

export default async function ReauthPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const safeNext = sanitizeNextPath(params.next);
  const destination = safeNext === "/reauth" || safeNext === "/login" ? "/" : safeNext;

  const ctx = await enforceSuperAdminMfaSetup();
  if (!ctx) {
    redirect(
      `/login?next=${encodeURIComponent(`/reauth?next=${encodeURIComponent(destination)}`)}`,
    );
  }

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-card border border-border-subtle bg-surface-raised p-6 shadow-raised">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Confirm your identity</h1>
        <p className="text-sm text-text-muted">
          Recent verification is required before continuing as{" "}
          <span className="font-medium text-foreground">{ctx.session.user.email}</span>.
        </p>
      </div>
      <ReauthForm nextPath={destination} hasTotp={ctx.session.user.twoFactorEnabled === true} />
    </section>
  );
}
