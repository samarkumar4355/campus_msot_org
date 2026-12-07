import type { HackathonListing } from "./sample-hackathons";

export interface HackathonPlatformSource {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly category:
    "Feed / API" | "India Hub" | "Global Hackathons" | "Web3" | "AI & Data" | "Cybersecurity";
  readonly feedType: "live_api" | "rss_feed" | "portal";
  readonly description: string;
}

export const HACKATHON_PLATFORM_SOURCES: readonly HackathonPlatformSource[] = [
  {
    id: "brabble-api",
    name: "Brabble API",
    url: "https://brabble.ai/api/listings?hub=hackathons",
    category: "Feed / API",
    feedType: "live_api",
    description: "Live JSON listings feed for hackathons.",
  },
  {
    id: "brabble-rss",
    name: "Brabble RSS",
    url: "https://brabble.ai/rss/hackathons.xml",
    category: "Feed / API",
    feedType: "rss_feed",
    description: "RSS XML feed for newly published hackathons.",
  },
  {
    id: "unstop",
    name: "Unstop",
    url: "https://unstop.com/hackathons",
    category: "India Hub",
    feedType: "portal",
    description:
      "Major Indian student hackathons, corporate hiring challenges & case competitions.",
  },
  {
    id: "devfolio",
    name: "Devfolio",
    url: "https://devfolio.co/hackathons",
    category: "India Hub",
    feedType: "portal",
    description: "Premier Indian college, ETHIndia, and builder hackathons.",
  },
  {
    id: "hack2skill",
    name: "Hack2Skill",
    url: "https://hack2skill.com/",
    category: "India Hub",
    feedType: "portal",
    description: "Government, Google, ISRO, and enterprise innovation challenges in India.",
  },
  {
    id: "commudle",
    name: "Commudle",
    url: "https://www.commudle.com/",
    category: "India Hub",
    feedType: "portal",
    description: "Developer community hackathons, GDGs, and campus tech events.",
  },
  {
    id: "konfhub",
    name: "KonfHub",
    url: "https://konfhub.com/",
    category: "India Hub",
    feedType: "portal",
    description: "Indian developer conferences, workshops, and community hackathons.",
  },
  {
    id: "hackerearth",
    name: "HackerEarth",
    url: "https://www.hackerearth.com/challenges/hackathon/",
    category: "Global Hackathons",
    feedType: "portal",
    description: "Enterprise coding challenges, hiring hackathons, and thematic sprints.",
  },
  {
    id: "devpost",
    name: "Devpost",
    url: "https://devpost.com/hackathons",
    category: "Global Hackathons",
    feedType: "portal",
    description: "Global online & university hackathons open to Indian students.",
  },
  {
    id: "hackclub",
    name: "Hack Club",
    url: "https://hackathons.hackclub.com/",
    category: "Global Hackathons",
    feedType: "portal",
    description: "Student-led high school & university hackathons worldwide.",
  },
  {
    id: "ethglobal",
    name: "ETHGlobal",
    url: "https://ethglobal.com/events",
    category: "Web3",
    feedType: "portal",
    description: "Global Ethereum & Web3 hackathons (including ETHOnline & India events).",
  },
  {
    id: "dorahacks",
    name: "DoraHacks",
    url: "https://dorahacks.io/",
    category: "Web3",
    feedType: "portal",
    description: "Web3, AI, and frontier-tech global hackathons & BUIDL grants.",
  },
  {
    id: "lablab",
    name: "lablab.ai",
    url: "https://lablab.ai/event",
    category: "AI & Data",
    feedType: "portal",
    description: "Global AI & LLM hackathons with cloud credits and cash prizes.",
  },
  {
    id: "kaggle",
    name: "Kaggle",
    url: "https://www.kaggle.com/competitions",
    category: "AI & Data",
    feedType: "portal",
    description: "Machine learning & data science competitions open worldwide.",
  },
  {
    id: "ctftime",
    name: "CTFtime",
    url: "https://ctftime.org/",
    category: "Cybersecurity",
    feedType: "live_api",
    description: "Global Capture The Flag (CTF) cybersecurity competitions calendar & live API.",
  },
];

export interface LiveFeedStatus {
  readonly source: string;
  readonly status: "ok" | "unavailable";
  readonly count: number;
}

interface FeedCache {
  readonly expiresAt: number;
  readonly items: readonly HackathonListing[];
  readonly statuses: readonly LiveFeedStatus[];
}

const FEED_CACHE_TTL_MS = 15 * 60 * 1000;
let cache: FeedCache | null = null;

function safeUrl(value: unknown, fallback: string): string {
  if (typeof value === "string" && /^https?:\/\//i.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

function parseBrabbleJson(json: unknown): HackathonListing[] {
  const rawList: unknown[] = Array.isArray(json)
    ? json
    : json && typeof json === "object" && "listings" in json && Array.isArray(json.listings)
      ? (json as { listings: unknown[] }).listings
      : json && typeof json === "object" && "data" in json && Array.isArray(json.data)
        ? (json as { data: unknown[] }).data
        : [];

  const now = new Date();
  const results: HackathonListing[] = [];
  for (let i = 0; i < Math.min(rawList.length, 12); i++) {
    const row = rawList[i];
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const title =
      typeof rec.title === "string"
        ? rec.title.trim()
        : typeof rec.name === "string"
          ? rec.name.trim()
          : "";
    if (!title) continue;
    const organiser =
      typeof rec.organiser === "string"
        ? rec.organiser.trim()
        : typeof rec.organizer === "string"
          ? rec.organizer.trim()
          : typeof rec.company === "string"
            ? rec.company.trim()
            : "Brabble Listing";
    const deadlineRaw = rec.deadline ?? rec.deadlineAt ?? rec.end_date ?? rec.ends_at;
    const parsedDeadline =
      typeof deadlineRaw === "string" && !Number.isNaN(Date.parse(deadlineRaw))
        ? new Date(deadlineRaw)
        : new Date(now.getTime() + 21 * 86_400_000);
    const url = safeUrl(rec.url ?? rec.apply_url ?? rec.link, "https://brabble.ai/");
    const summary =
      typeof rec.description === "string"
        ? rec.description.slice(0, 220)
        : typeof rec.summary === "string"
          ? rec.summary.slice(0, 220)
          : "Live hackathon listing fetched from Brabble API.";
    results.push({
      id: `live-brabble-${i}-${title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 24)}`,
      title,
      organiser,
      organiserType: "major_org",
      sourcePlatform: "Brabble",
      isLiveFeed: true,
      editionYear: parsedDeadline.getUTCFullYear(),
      mode: "online",
      location:
        typeof rec.location === "string" && rec.location.trim()
          ? rec.location.trim()
          : "Online / Global",
      deadlineAt: parsedDeadline.toISOString(),
      eventDates: parsedDeadline.toLocaleDateString("en-IN", { month: "short", year: "numeric" }),
      prizePool:
        typeof rec.prize === "string" && rec.prize.trim()
          ? rec.prize.trim()
          : "See official listing",
      eligibility: "Open to students",
      teamSize: "See official rules",
      applyUrl: url,
      sourceUrl: "https://brabble.ai/api/listings?hub=hackathons",
      summary,
      tags: ["Live Feed", "Brabble"],
      verifiedAt: now.toISOString(),
      publishStatus: "published",
    });
  }
  return results;
}

function parseBrabbleRss(xml: string): HackathonListing[] {
  const items: HackathonListing[] = [];
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);
  const now = new Date();
  let idx = 0;
  for (const match of itemMatches) {
    if (idx >= 10) break;
    const block = match[1] ?? "";
    const titleMatch = block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
    const descMatch = block.match(
      /<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i,
    );
    const title = titleMatch?.[1]?.trim() ?? "";
    if (!title) continue;
    const link = safeUrl(linkMatch?.[1]?.trim(), "https://brabble.ai/rss/hackathons.xml");
    const desc = (descMatch?.[1] ?? "Live hackathon listing from Brabble RSS.")
      .replace(/<[^>]+>/g, "")
      .trim()
      .slice(0, 220);
    items.push({
      id: `live-brabble-rss-${idx}`,
      title,
      organiser: "Brabble RSS",
      organiserType: "major_org",
      sourcePlatform: "Brabble",
      isLiveFeed: true,
      editionYear: now.getUTCFullYear(),
      mode: "online",
      location: "Online / Global",
      deadlineAt: new Date(now.getTime() + 21 * 86_400_000).toISOString(),
      eventDates: "Upcoming",
      prizePool: "See official listing",
      eligibility: "Open to students",
      teamSize: "See official rules",
      applyUrl: link,
      sourceUrl: "https://brabble.ai/rss/hackathons.xml",
      summary: desc || "Live hackathon listing from Brabble RSS.",
      tags: ["Live RSS", "Brabble"],
      verifiedAt: now.toISOString(),
      publishStatus: "published",
    });
    idx += 1;
  }
  return items;
}

function parseCtftimeJson(json: unknown): HackathonListing[] {
  if (!Array.isArray(json)) return [];
  const now = new Date();
  const results: HackathonListing[] = [];
  for (const row of json.slice(0, 6)) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const title = typeof rec.title === "string" ? rec.title.trim() : "";
    if (!title) continue;
    const finish =
      typeof rec.finish === "string" && !Number.isNaN(Date.parse(rec.finish))
        ? new Date(rec.finish)
        : new Date(now.getTime() + 14 * 86_400_000);
    const url = safeUrl(rec.url ?? rec.ctftime_url, "https://ctftime.org/");
    const organisers = Array.isArray(rec.organizers)
      ? rec.organizers
          .map((o: unknown) => {
            if (o && typeof o === "object" && "name" in o) {
              const name = (o as Record<string, unknown>).name;
              return typeof name === "string" ? name : "";
            }
            return "";
          })
          .filter(Boolean)
          .join(", ")
      : "";
    const rawId = typeof rec.id === "number" || typeof rec.id === "string" ? String(rec.id) : title;
    results.push({
      id: `live-ctftime-${rawId.slice(0, 24)}`,
      title,
      organiser: organisers || "CTFtime Community",
      organiserType: "major_org",
      sourcePlatform: "CTFtime",
      isLiveFeed: true,
      editionYear: finish.getUTCFullYear(),
      mode: rec.onsite === true ? "onsite" : "online",
      location:
        typeof rec.location === "string" && rec.location.trim()
          ? rec.location.trim()
          : "Online (Global)",
      deadlineAt: finish.toISOString(),
      eventDates: finish.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
      prizePool: "CTFtime rating points & prizes",
      eligibility: "Open to students & security teams worldwide",
      teamSize: "Team / Individual",
      applyUrl: url,
      sourceUrl: safeUrl(rec.ctftime_url, "https://ctftime.org/"),
      summary:
        typeof rec.description === "string" && rec.description.trim()
          ? rec.description.trim().slice(0, 220)
          : "Live Capture The Flag (CTF) cybersecurity competition from CTFtime.",
      tags: ["Live Feed", "CTFtime", "Cybersecurity"],
      verifiedAt: now.toISOString(),
      publishStatus: "published",
    });
  }
  return results;
}

export async function fetchLiveHackathonFeeds(): Promise<{
  readonly items: readonly HackathonListing[];
  readonly statuses: readonly LiveFeedStatus[];
}> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) {
    return { items: cache.items, statuses: cache.statuses };
  }

  const items: HackathonListing[] = [];
  const statuses: LiveFeedStatus[] = [];

  // 1. Brabble JSON API (fallback to Brabble RSS XML)
  try {
    const res = await fetch("https://brabble.ai/api/listings?hub=hackathons", {
      headers: { Accept: "application/json", "User-Agent": "campus-msot" },
      signal: AbortSignal.timeout(3500),
    });
    if (res.ok) {
      const parsed = parseBrabbleJson(await res.json());
      items.push(...parsed);
      statuses.push({ source: "Brabble API", status: "ok", count: parsed.length });
    } else {
      throw new Error("Brabble API non-OK");
    }
  } catch {
    try {
      const rssRes = await fetch("https://brabble.ai/rss/hackathons.xml", {
        headers: { Accept: "application/rss+xml, application/xml", "User-Agent": "campus-msot" },
        signal: AbortSignal.timeout(3500),
      });
      if (rssRes.ok) {
        const parsed = parseBrabbleRss(await rssRes.text());
        items.push(...parsed);
        statuses.push({ source: "Brabble RSS", status: "ok", count: parsed.length });
      } else {
        statuses.push({ source: "Brabble API / RSS", status: "unavailable", count: 0 });
      }
    } catch {
      statuses.push({ source: "Brabble API / RSS", status: "unavailable", count: 0 });
    }
  }

  // 2. CTFtime public JSON API
  try {
    const startSec = Math.floor(now / 1000);
    const finishSec = startSec + 60 * 86400;
    const res = await fetch(
      `https://ctftime.org/api/v1/events/?limit=6&start=${startSec}&finish=${finishSec}`,
      {
        headers: { Accept: "application/json", "User-Agent": "campus-msot" },
        signal: AbortSignal.timeout(3500),
      },
    );
    if (res.ok) {
      const parsed = parseCtftimeJson(await res.json());
      items.push(...parsed);
      statuses.push({ source: "CTFtime API", status: "ok", count: parsed.length });
    } else {
      statuses.push({ source: "CTFtime API", status: "unavailable", count: 0 });
    }
  } catch {
    statuses.push({ source: "CTFtime API", status: "unavailable", count: 0 });
  }

  cache = { expiresAt: now + FEED_CACHE_TTL_MS, items, statuses };
  return { items, statuses };
}
