import Link from "next/link";

import { scopeFor } from "@campus-msot/core/authz";
import { listAdminLandingCards } from "@campus-msot/core/landing";

import type { Metadata } from "next";

import { ExportMenu } from "@/components/exports/export-menu";
import { LandingCardsManager } from "@/components/landing/landing-cards-manager";
import { PermissionDenied } from "@/components/ui/feedback";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Landing Cards · Mirai HQ",
  robots: { index: false, follow: false },
};

export default async function HqLandingSettingsPage() {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;

  const scope = await scopeFor(access.data.viewer, "settings", "read");
  const rows = await listAdminLandingCards(scope);
  const cards = rows.map(({ card, creatorName, updaterName }) => ({
    id: card.id,
    title: card.title,
    description: card.description,
    link: card.link,
    imageUrl: card.imageUrl,
    order: card.order,
    active: card.active,
    creatorName,
    updaterName,
  }));

  return (
    <div className="space-y-6">
      <div>
        <Link href="/hq/settings" className="text-sm text-accent-text underline">
          ← Back to Settings
        </Link>
        <p className="mt-2 text-sm text-text-muted">Mirai HQ · Public home</p>
        <h1 className="text-2xl font-semibold">Landing Cards</h1>
        <p className="text-sm text-text-muted">
          Manage the cards displayed on the public Campus MSOT landing page. Links accept internal
          paths or HTTPS URLs; optional images require HTTPS URLs.
        </p>
      </div>

      <ExportMenu csvHref="/api/v1/exports/landing.cards.csv" />
      <LandingCardsManager cards={cards} />
    </div>
  );
}
