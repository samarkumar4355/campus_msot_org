import { DraftReviewBanner } from "../_components/draft-banner";

import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata = {
  title: "Privacy Policy",
};

export default async function PrivacyPage() {
  await enforceSuperAdminMfaSetup();

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 py-6">
      <DraftReviewBanner />
      <h1 className="text-3xl font-semibold">Privacy Policy</h1>
      <p className="text-base text-text-muted">
        Outline of how Campus MSOT collects, restricts, and retains student and staff information.
      </p>
      <section className="flex flex-col gap-2 rounded-card border border-border-subtle bg-card-bg p-5 text-sm text-text-muted">
        <h2 className="text-base font-semibold text-foreground">Data Protection</h2>
        <p>
          Student records are never exposed to anonymous visitors or search engines. Final legal
          terms and retention schedules are pending owner approval (OQ-24).
        </p>
      </section>
    </div>
  );
}
