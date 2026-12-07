import Link from "next/link";

import { DevSampleBanner } from "../_components/dev-sample";
import {
  fetchLiveHackathonFeeds,
  HACKATHON_PLATFORM_SOURCES,
} from "../_components/hackathon-feeds";
import { getInitialHackathons } from "../_components/sample-hackathons";

import { HackathonsExplorer } from "./hackathons-explorer";

export const dynamic = "force-dynamic";

export default async function DevHackathonsPage() {
  const curated = getInitialHackathons();
  const live = await fetchLiveHackathonFeeds();
  const hackathons = [...live.items, ...curated];
  return (
    <main id="main-content" className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Indian Student Hackathons</h1>
          <p className="text-sm text-text-muted">
            Government hackathons (SIH, ISRO, IndiaAI), private company challenges (Adobe, Flipkart,
            Walmart), major global tech competitions (Google, Microsoft, Meta), plus live &amp;
            curated listings across 15 hackathon platforms. Expired hackathons are automatically
            removed from the student view and reappear when a new edition opens.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link href="/dev/rankings" className="text-accent-text underline">
            Student Rankings
          </Link>
          <Link href="/dev" className="text-text-muted underline">
            Dev gallery
          </Link>
        </div>
      </div>

      <DevSampleBanner>
        Combines live server-side feeds (Brabble API/RSS &amp; CTFtime API, cached 15 min) with
        curated hackathon listings across all 15 platforms. Switch to{" "}
        <strong>Curator / History View</strong> to test deadline expiry and re-opening a hackathon
        for its next edition.
      </DevSampleBanner>

      <HackathonsExplorer
        initialItems={hackathons}
        platforms={HACKATHON_PLATFORM_SOURCES}
        feedStatuses={live.statuses}
      />
    </main>
  );
}
