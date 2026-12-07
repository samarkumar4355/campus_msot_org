import { DraftReviewBanner } from "../_components/draft-banner";

import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata = {
  title: "About",
};

export default async function AboutPage() {
  await enforceSuperAdminMfaSetup();

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 py-6">
      <DraftReviewBanner />
      <h1 className="text-3xl font-semibold">About Campus MSOT</h1>
      <p className="text-base text-text-muted">
        Campus MSOT is the shared student readiness, verified portfolio, and placement preparation
        portal for Mirai School of Technology campuses.
      </p>
      <section className="flex flex-col gap-2 rounded-card border border-border-subtle bg-card-bg p-5 text-sm text-text-muted">
        <h2 className="text-base font-semibold text-foreground">Core Principles</h2>
        <p>Verified work and server-side authorization govern all student and campus records.</p>
      </section>
    </div>
  );
}
