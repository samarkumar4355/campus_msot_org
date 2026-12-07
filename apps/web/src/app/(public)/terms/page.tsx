import { DraftReviewBanner } from "../_components/draft-banner";

import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata = {
  title: "Terms of Use",
};

export default async function TermsPage() {
  await enforceSuperAdminMfaSetup();

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 py-6">
      <DraftReviewBanner />
      <h1 className="text-3xl font-semibold">Terms of Use</h1>
      <p className="text-base text-text-muted">
        Terms governing access to Campus MSOT for students, campus administrators, and visitors.
      </p>
      <section className="flex flex-col gap-2 rounded-card border border-border-subtle bg-card-bg p-5 text-sm text-text-muted">
        <h2 className="text-base font-semibold text-foreground">Acceptable Use</h2>
        <p>
          Final terms of use are pending owner and legal review before production launch (OQ-24).
        </p>
      </section>
    </div>
  );
}
