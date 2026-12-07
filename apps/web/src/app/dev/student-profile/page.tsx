import Link from "next/link";

import { DevSampleBanner } from "../_components/dev-sample";

import type { ActivityHeatmapDay, StudentMemberProfile } from "@campus-msot/core/dal";

import { StudentProfileView } from "@/components/directory/student-profile-view";

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 86_400_000);
}

function buildSampleHeatmap(seed: number, density: number): readonly ActivityHeatmapDay[] {
  const days: ActivityHeatmapDay[] = [];
  const today = new Date();
  const baseUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  for (let i = 0; i < 364; i++) {
    const d = new Date(baseUtc - i * 86_400_000);
    const hash = Math.abs(Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453) % 1;
    const count = hash < density ? Math.max(1, Math.round(((hash / density) * 8) % 9)) : 0;
    if (count > 0) {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, "0");
      const day = String(d.getUTCDate()).padStart(2, "0");
      days.push({ date: `${y}-${m}-${day}`, count });
    }
  }
  return days;
}

const SAMPLE_CAMPUSES = [
  {
    key: "hi-tech",
    name: "Hi-Tech",
    studentName: "Aarav Sharma (Dev Sample)",
    slug: "aarav-sharma-sample",
    track: "Systems & Full-Stack Engineering",
  },
  {
    key: "rathinam",
    name: "Rathinam",
    studentName: "Diya Menon (Dev Sample)",
    slug: "diya-menon-sample",
    track: "Cloud & Distributed Systems",
  },
  {
    key: "jagannath-university",
    name: "Jagannath University",
    studentName: "Rohan Verma (Dev Sample)",
    slug: "rohan-verma-sample",
    track: "AI Systems & Competitive Programming",
  },
] as const;

type SampleCampusKey = (typeof SAMPLE_CAMPUSES)[number]["key"];

function buildSampleProfile(campusKey: SampleCampusKey): StudentMemberProfile {
  const campus = SAMPLE_CAMPUSES.find((c) => c.key === campusKey) ?? SAMPLE_CAMPUSES[0];
  return {
    isOwn: false,
    studentId: "00000000-0000-4000-8000-000000000001",
    profileSlug: campus.slug,
    fullName: campus.studentName,
    campusLabel: campus.name,
    batchLabel: "B.Tech CSE 2024–2028",
    yearOfStudy: 3,
    track: campus.track,
    about: {
      bio: "Third-year CS student building distributed systems, developer tools, and open-source TypeScript libraries. Exploring Rust, Postgres internals, and competitive programming.",
      skills: ["TypeScript", "Next.js", "PostgreSQL", "Rust", "C++", "Docker", "System Design"],
      interests: ["Open Source", "Competitive Programming", "Compilers", "Hackathons"],
    },
    links: [
      { platform: "github", label: "GitHub", url: "https://github.com/octocat" },
      { platform: "linkedin", label: "LinkedIn", url: "https://linkedin.com/in/example" },
      { platform: "leetcode", label: "LeetCode", url: "https://leetcode.com/u/example" },
      {
        platform: "codeforces",
        label: "Codeforces",
        url: "https://codeforces.com/profile/example",
      },
      { platform: "codechef", label: "CodeChef", url: "https://www.codechef.com/users/example" },
    ],
    coding: [
      {
        platform: "codeforces",
        handle: "aarav_cf",
        profileUrl: "https://codeforces.com/profile/example",
        state: "ok",
        rating: 1684,
        maxRating: 1712,
        rankTitle: "Expert",
        stars: null,
        solvedTotal: 342,
        solvedEasy: null,
        solvedMedium: null,
        solvedHard: null,
        contestsCount: 34,
        globalRank: 14250,
        streakCurrent: 8,
        streakMax: 27,
        lastContestDelta: 37,
        problemPoints: null,
        source: "api",
        asOf: daysAgo(0),
        lastSuccessAt: daysAgo(0),
        history: [
          { at: daysAgo(330), rating: 1265, solvedTotal: 92 },
          { at: daysAgo(285), rating: 1340, solvedTotal: 120 },
          { at: daysAgo(240), rating: 1412, solvedTotal: 158 },
          { at: daysAgo(195), rating: 1495, solvedTotal: 198 },
          { at: daysAgo(150), rating: 1542, solvedTotal: 236 },
          { at: daysAgo(105), rating: 1580, solvedTotal: 275 },
          { at: daysAgo(60), rating: 1615, solvedTotal: 304 },
          { at: daysAgo(25), rating: 1622, solvedTotal: 318 },
          { at: daysAgo(16), rating: 1647, solvedTotal: 331 },
          { at: daysAgo(6), rating: 1654, solvedTotal: 336 },
          { at: daysAgo(3), rating: 1660, solvedTotal: 339 },
          { at: daysAgo(1), rating: 1684, solvedTotal: 342 },
        ],
        activityHeatmap: buildSampleHeatmap(1, 0.52),
      },
      {
        platform: "leetcode",
        handle: "aarav_lc",
        profileUrl: "https://leetcode.com/u/example",
        state: "manual_verified",
        rating: 1945,
        maxRating: 1982,
        rankTitle: "Knight",
        stars: null,
        solvedTotal: 486,
        solvedEasy: 162,
        solvedMedium: 248,
        solvedHard: 76,
        contestsCount: 28,
        globalRank: 18420,
        streakCurrent: 19,
        streakMax: 64,
        lastContestDelta: 24,
        problemPoints: 1420,
        source: "manual",
        asOf: daysAgo(1),
        lastSuccessAt: daysAgo(1),
        history: [
          { at: daysAgo(330), rating: 1580, solvedTotal: 185 },
          { at: daysAgo(270), rating: 1650, solvedTotal: 242 },
          { at: daysAgo(210), rating: 1710, solvedTotal: 295 },
          { at: daysAgo(165), rating: 1765, solvedTotal: 338 },
          { at: daysAgo(120), rating: 1805, solvedTotal: 372 },
          { at: daysAgo(75), rating: 1852, solvedTotal: 408 },
          { at: daysAgo(45), rating: 1880, solvedTotal: 430 },
          { at: daysAgo(21), rating: 1902, solvedTotal: 454 },
          { at: daysAgo(14), rating: 1915, solvedTotal: 468 },
          { at: daysAgo(5), rating: 1921, solvedTotal: 479 },
          { at: daysAgo(2), rating: 1934, solvedTotal: 483 },
          { at: daysAgo(1), rating: 1945, solvedTotal: 486 },
        ],
        activityHeatmap: buildSampleHeatmap(2, 0.65),
      },
      {
        platform: "codechef",
        handle: "aarav_cc",
        profileUrl: "https://www.codechef.com/users/example",
        state: "manual_verified",
        rating: 1842,
        maxRating: 1870,
        rankTitle: "4★",
        stars: 4,
        solvedTotal: 215,
        solvedEasy: null,
        solvedMedium: null,
        solvedHard: null,
        contestsCount: 19,
        globalRank: 9820,
        streakCurrent: 5,
        streakMax: 21,
        lastContestDelta: 18,
        problemPoints: null,
        source: "manual",
        asOf: daysAgo(2),
        lastSuccessAt: daysAgo(2),
        history: [
          { at: daysAgo(300), rating: 1480, solvedTotal: 72 },
          { at: daysAgo(240), rating: 1550, solvedTotal: 95 },
          { at: daysAgo(180), rating: 1630, solvedTotal: 124 },
          { at: daysAgo(140), rating: 1690, solvedTotal: 150 },
          { at: daysAgo(80), rating: 1748, solvedTotal: 178 },
          { at: daysAgo(20), rating: 1795, solvedTotal: 201 },
          { at: daysAgo(6), rating: 1824, solvedTotal: 210 },
          { at: daysAgo(2), rating: 1842, solvedTotal: 215 },
        ],
        activityHeatmap: buildSampleHeatmap(3, 0.4),
      },
    ],
    openSource: {
      handle: "octocat",
      profileUrl: "https://github.com/octocat",
      ownershipVerified: true,
      state: "ok",
      lastSuccessAt: daysAgo(0),
      metrics: {
        totalQualifying: 24,
        open: 3,
        merged: 19,
        closedUnmerged: 2,
        reposCount: 7,
        orgsCount: 4,
        lastPrAt: daysAgo(3),
        asOf: daysAgo(0),
      },
      activity: {
        contributions365d: 612,
        restrictedContributions365d: 48,
        asOf: daysAgo(0),
      },
      activityHeatmap: buildSampleHeatmap(4, 0.72),
      topOrganisations: [
        { login: "vercel", htmlUrl: "https://github.com/vercel", count: 8 },
        { login: "drizzle-team", htmlUrl: "https://github.com/drizzle-team", count: 6 },
        { login: "vitest-dev", htmlUrl: "https://github.com/vitest-dev", count: 5 },
      ],
      topRepositories: [
        { fullName: "vercel/next.js", htmlUrl: "https://github.com/vercel/next.js", count: 8 },
        {
          fullName: "drizzle-team/drizzle-orm",
          htmlUrl: "https://github.com/drizzle-team/drizzle-orm",
          count: 6,
        },
      ],
      publicProfile: {
        status: "ok",
        avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
        bio: "Building open-source developer tools, Postgres utilities, and student infrastructure.",
        publicReposCount: 28,
        followers: 134,
        following: 41,
        fetchedAt: daysAgo(0),
        repos: [
          {
            id: 101,
            name: "pg-query-profiler",
            fullName: "octocat/pg-query-profiler",
            htmlUrl: "https://github.com/octocat/pg-query-profiler",
            description: "Zero-overhead PostgreSQL EXPLAIN ANALYZE visualizer for CLI and web.",
            language: "TypeScript",
            stars: 84,
            forks: 12,
            isFork: false,
            updatedAt: daysAgo(1).toISOString(),
          },
          {
            id: 102,
            name: "campus-sync-kit",
            fullName: "octocat/campus-sync-kit",
            htmlUrl: "https://github.com/octocat/campus-sync-kit",
            description: "Rate-limited polling utilities for competitive programming APIs.",
            language: "TypeScript",
            stars: 41,
            forks: 7,
            isFork: false,
            updatedAt: daysAgo(4).toISOString(),
          },
          {
            id: 103,
            name: "rust-kv-engine",
            fullName: "octocat/rust-kv-engine",
            htmlUrl: "https://github.com/octocat/rust-kv-engine",
            description: "LSM-tree key-value storage engine written in Rust with WAL compaction.",
            language: "Rust",
            stars: 63,
            forks: 9,
            isFork: false,
            updatedAt: daysAgo(9).toISOString(),
          },
          {
            id: 104,
            name: "algo-visualizer-web",
            fullName: "octocat/algo-visualizer-web",
            htmlUrl: "https://github.com/octocat/algo-visualizer-web",
            description: "Interactive graph and DP algorithm step-through tool for students.",
            language: "TypeScript",
            stars: 29,
            forks: 5,
            isFork: false,
            updatedAt: daysAgo(15).toISOString(),
          },
        ],
      },
    },
    projects: [
      {
        id: "proj-1",
        title: "Campus Attendance & Lab Telemetry",
        shortDesc: "Offline-first lab check-in and real-time seat availability dashboard.",
        longDesc:
          "Built for 600+ students across 4 labs with signed QR tokens, Postgres advisory locks, and exportable CSV reports.",
        category: "Web Application",
        role: "Lead Backend Engineer",
        techTags: ["Next.js", "PostgreSQL", "Drizzle ORM", "TypeScript"],
        liveUrl: "https://example.test/lab-telemetry",
        repoUrl: "https://github.com/octocat/pg-query-profiler",
        demoVideoUrl: null,
        team: [
          { name: "Aarav Sharma", role: "Backend" },
          { name: "Meera Nair", role: "Frontend" },
        ],
        startedOn: "2026-01-15",
        completedOn: "2026-05-20",
        verifiedAt: daysAgo(10),
      },
    ],
    achievements: [
      {
        id: "ach-1",
        title: "ICPC Asia West Regionalist",
        description: "Ranked in the top 60 teams across India in the ICPC preliminary round.",
        issuer: "ICPC Foundation",
        eventName: "ICPC Asia West 2026",
        achievedOn: "2026-10-18",
        resultRank: "Rank 54",
        category: "Competitive Programming",
        proofUrl: "https://example.test/icpc-proof",
        relatedUrl: null,
      },
    ],
    hackathons: [
      {
        id: "hack-1",
        title: "Smart India Hackathon 2026 — Grid Load Forecaster",
        eventName: "Smart India Hackathon 2026",
        organiser: "Ministry of Education Innovation Cell",
        level: "National",
        result: "Winner (1st Place)",
        eventDate: "2026-08-22",
        proofUrl: "https://example.test/sih-2026",
      },
    ],
    certificates: [
      {
        id: "cert-1",
        title: "AWS Certified Solutions Architect – Associate",
        issuer: "Amazon Web Services",
        area: "Cloud Architecture",
        grade: "Score 845/1000",
        issuedOn: "2026-06-10",
        credentialId: "AWS-DEV-SAMPLE-001",
        verificationUrl: "https://example.test/aws-verify",
      },
    ],
  };
}

export default async function DevStudentProfilePage({
  searchParams,
}: {
  readonly searchParams: Promise<{ campus?: string }>;
}) {
  const { campus } = await searchParams;
  const activeKey: SampleCampusKey =
    SAMPLE_CAMPUSES.find((c) => c.key === campus)?.key ?? "hi-tech";
  const profile = buildSampleProfile(activeKey);
  return (
    <main id="main-content" className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/dev/rankings" className="text-sm font-medium text-accent-text underline">
            ← Student Rankings (Mirai &amp; Campus)
          </Link>
          <Link href="/dev" className="text-sm text-text-muted underline">
            Dev gallery
          </Link>
        </div>
        <nav aria-label="Sample campus selector" className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-text-muted uppercase">Campus:</span>
          {SAMPLE_CAMPUSES.map((c) => (
            <Link
              key={c.key}
              href={`/dev/student-profile?campus=${c.key}`}
              className={
                c.key === activeKey
                  ? "animated-multi-border-active rounded-full px-3.5 py-1 text-sm font-semibold text-foreground"
                  : "animated-multi-border rounded-full px-3.5 py-1 text-sm text-foreground transition-transform hover:scale-[1.02]"
              }
            >
              {c.name}
            </Link>
          ))}
        </nav>
      </div>
      <DevSampleBanner>
        Development preview of <code>StudentProfileView</code> with dummy student data (not live).
      </DevSampleBanner>
      <StudentProfileView profile={profile} />
    </main>
  );
}
