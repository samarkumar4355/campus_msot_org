import { DraftReviewBanner } from "../_components/draft-banner";

import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata = {
  title: "Help",
};

export default async function HelpPage() {
  await enforceSuperAdminMfaSetup();

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 py-6">
      <DraftReviewBanner />
      <h1 className="text-3xl font-semibold">Help & Support</h1>
      <p className="text-base text-text-muted">
        Guidance for student sign-in, account activation, and campus administration.
      </p>
      <section className="flex flex-col gap-2 rounded-card border border-border-subtle bg-card-bg p-5 text-sm text-text-muted">
        <h2 className="text-base font-semibold text-foreground">Getting Help</h2>
        <p>
          If your roster details need correction or your account cannot sign in, contact your campus
          administrator.
        </p>
      </section>
    </div>
  );
}
