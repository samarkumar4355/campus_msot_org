import type { ActivityHeatmapDay, StudentMemberProfile } from "@campus-msot/core/dal";

export const SAMPLE_CAMPUSES = [
  { key: "hi-tech", name: "Hi-Tech" },
  { key: "rathinam", name: "Rathinam" },
  { key: "jagannath-university", name: "Jagannath University" },
] as const;

export type SampleCampusKey = (typeof SAMPLE_CAMPUSES)[number]["key"];

export interface SampleStudentRecord {
  readonly id: string;
  readonly slug: string;
  readonly campusKey: SampleCampusKey;
  readonly campusName: string;
  readonly profile: StudentMemberProfile;
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 86_400_000);
}

export function buildSampleHeatmap(seed: number, density: number): readonly ActivityHeatmapDay[] {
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

function buildHistory(
  endRating: number,
  ratingSpan: number,
  endSolved: number,
  solvedSpan: number,
  seed: number,
) {
  const offsets = [330, 285, 240, 195, 150, 105, 60, 25, 16, 6, 3, 1];
  return offsets.map((days, idx) => {
    const progress = idx / (offsets.length - 1);
    const wave = Math.round(Math.sin(idx * 1.3 + seed) * 18);
    const rating =
      idx === offsets.length - 1
        ? endRating
        : Math.max(900, Math.round(endRating - ratingSpan * (1 - progress) + wave));
    const solvedTotal =
      idx === offsets.length - 1
        ? endSolved
        : Math.max(10, Math.round(endSolved - solvedSpan * (1 - progress)));
    return { at: daysAgo(days), rating, solvedTotal };
  });
}

interface StudentSeedSpec {
  readonly id: string;
  readonly slug: string;
  readonly fullName: string;
  readonly campusKey: SampleCampusKey;
  readonly campusName: string;
  readonly yearOfStudy: number;
  readonly track: string;
  readonly bio: string;
  readonly skills: readonly string[];
  readonly cf: {
    rating: number;
    max: number;
    rank: string;
    solved: number;
    contests: number;
    delta: number;
  };
  readonly lc: {
    rating: number;
    max: number;
    badge: string;
    easy: number;
    med: number;
    hard: number;
    contests: number;
    globalRank: number;
  };
  readonly cc: { rating: number; max: number; stars: number; solved: number; contests: number };
  readonly oss: {
    handle: string;
    totalPrs: number;
    mergedPrs: number;
    openPrs: number;
    contributions365d: number;
    publicRepos: number;
    followers: number;
    following: number;
  };
  readonly seed: number;
}

const STUDENT_SPECS: readonly StudentSeedSpec[] = [
  {
    id: "st-1",
    slug: "aarav-sharma",
    fullName: "Aarav Sharma",
    campusKey: "hi-tech",
    campusName: "Hi-Tech",
    yearOfStudy: 3,
    track: "Systems & Full-Stack Engineering",
    bio: "Third-year CS student building distributed systems, Postgres tools, and open-source TypeScript packages.",
    skills: ["TypeScript", "Next.js", "PostgreSQL", "Rust", "C++"],
    cf: { rating: 1742, max: 1768, rank: "Expert", solved: 388, contests: 38, delta: 37 },
    lc: {
      rating: 1965,
      max: 1994,
      badge: "Knight",
      easy: 170,
      med: 268,
      hard: 84,
      contests: 30,
      globalRank: 16200,
    },
    cc: { rating: 1864, max: 1890, stars: 4, solved: 224, contests: 21 },
    oss: {
      handle: "aarav-dev",
      totalPrs: 28,
      mergedPrs: 23,
      openPrs: 3,
      contributions365d: 640,
      publicRepos: 28,
      followers: 134,
      following: 41,
    },
    seed: 1,
  },
  {
    id: "st-2",
    slug: "priya-verma",
    fullName: "Priya Verma",
    campusKey: "hi-tech",
    campusName: "Hi-Tech",
    yearOfStudy: 2,
    track: "Open Source & Developer Tooling",
    bio: "Open-source contributor focused on build systems, compilers, and accessible web interfaces.",
    skills: ["TypeScript", "React", "Go", "GraphQL", "Docker"],
    cf: { rating: 1510, max: 1545, rank: "Specialist", solved: 245, contests: 22, delta: 19 },
    lc: {
      rating: 1812,
      max: 1840,
      badge: "Knight",
      easy: 145,
      med: 205,
      hard: 52,
      contests: 20,
      globalRank: 31400,
    },
    cc: { rating: 1720, max: 1745, stars: 3, solved: 168, contests: 15 },
    oss: {
      handle: "priya-oss",
      totalPrs: 42,
      mergedPrs: 36,
      openPrs: 4,
      contributions365d: 890,
      publicRepos: 35,
      followers: 210,
      following: 58,
    },
    seed: 2,
  },
  {
    id: "st-3",
    slug: "kabir-singh",
    fullName: "Kabir Singh",
    campusKey: "hi-tech",
    campusName: "Hi-Tech",
    yearOfStudy: 3,
    track: "Competitive Programming & Algorithms",
    bio: "ICPC regionalist and algorithms enthusiast focused on graph theory and dynamic programming.",
    skills: ["C++", "Python", "Algorithms", "Linux"],
    cf: { rating: 1865, max: 1890, rank: "Expert", solved: 540, contests: 51, delta: 44 },
    lc: {
      rating: 2088,
      max: 2110,
      badge: "Guardian",
      easy: 190,
      med: 340,
      hard: 132,
      contests: 36,
      globalRank: 7400,
    },
    cc: { rating: 2015, max: 2040, stars: 5, solved: 310, contests: 29 },
    oss: {
      handle: "kabir-cp",
      totalPrs: 9,
      mergedPrs: 7,
      openPrs: 1,
      contributions365d: 260,
      publicRepos: 14,
      followers: 68,
      following: 25,
    },
    seed: 3,
  },
  {
    id: "st-4",
    slug: "diya-menon",
    fullName: "Diya Menon",
    campusKey: "rathinam",
    campusName: "Rathinam",
    yearOfStudy: 3,
    track: "Cloud & Distributed Systems",
    bio: "Building Kubernetes operators, observability pipelines, and contributing to CNCF projects.",
    skills: ["Go", "Kubernetes", "TypeScript", "PostgreSQL", "AWS"],
    cf: { rating: 1658, max: 1690, rank: "Expert", solved: 318, contests: 31, delta: 28 },
    lc: {
      rating: 1924,
      max: 1950,
      badge: "Knight",
      easy: 158,
      med: 244,
      hard: 72,
      contests: 26,
      globalRank: 21100,
    },
    cc: { rating: 1830, max: 1855, stars: 4, solved: 204, contests: 19 },
    oss: {
      handle: "diya-cloud",
      totalPrs: 49,
      mergedPrs: 43,
      openPrs: 4,
      contributions365d: 940,
      publicRepos: 41,
      followers: 265,
      following: 64,
    },
    seed: 4,
  },
  {
    id: "st-5",
    slug: "karthik-rajan",
    fullName: "Karthik Rajan",
    campusKey: "rathinam",
    campusName: "Rathinam",
    yearOfStudy: 2,
    track: "Competitive Programming & Backend",
    bio: "Passionate about data structures, backend APIs, and participating in weekly Div 1/2 contests.",
    skills: ["C++", "Java", "Spring Boot", "PostgreSQL"],
    cf: { rating: 1912, max: 1945, rank: "Candidate Master", solved: 615, contests: 58, delta: 52 },
    lc: {
      rating: 2140,
      max: 2175,
      badge: "Guardian",
      easy: 205,
      med: 365,
      hard: 148,
      contests: 41,
      globalRank: 5120,
    },
    cc: { rating: 2068, max: 2095, stars: 5, solved: 342, contests: 33 },
    oss: {
      handle: "karthik-algo",
      totalPrs: 14,
      mergedPrs: 11,
      openPrs: 2,
      contributions365d: 380,
      publicRepos: 19,
      followers: 94,
      following: 30,
    },
    seed: 5,
  },
  {
    id: "st-6",
    slug: "ananya-iyer",
    fullName: "Ananya Iyer",
    campusKey: "rathinam",
    campusName: "Rathinam",
    yearOfStudy: 2,
    track: "AI Systems & Full-Stack",
    bio: "Designing ML evaluation tooling, full-stack Next.js portals, and student developer workflows.",
    skills: ["Python", "PyTorch", "TypeScript", "Next.js"],
    cf: { rating: 1460, max: 1495, rank: "Specialist", solved: 210, contests: 19, delta: -12 },
    lc: {
      rating: 1785,
      max: 1810,
      badge: "Knight",
      easy: 140,
      med: 192,
      hard: 48,
      contests: 18,
      globalRank: 36800,
    },
    cc: { rating: 1690, max: 1715, stars: 3, solved: 154, contests: 14 },
    oss: {
      handle: "ananya-ml",
      totalPrs: 31,
      mergedPrs: 27,
      openPrs: 3,
      contributions365d: 710,
      publicRepos: 26,
      followers: 148,
      following: 47,
    },
    seed: 6,
  },
  {
    id: "st-7",
    slug: "rohan-choudhary",
    fullName: "Rohan Choudhary",
    campusKey: "jagannath-university",
    campusName: "Jagannath University",
    yearOfStudy: 3,
    track: "Full-Stack & Open Source",
    bio: "Maintainer of student open-source libraries and winner of two national hackathons.",
    skills: ["TypeScript", "Node.js", "PostgreSQL", "Next.js", "Redis"],
    cf: { rating: 1695, max: 1720, rank: "Expert", solved: 356, contests: 35, delta: 31 },
    lc: {
      rating: 1988,
      max: 2015,
      badge: "Knight",
      easy: 176,
      med: 280,
      hard: 92,
      contests: 32,
      globalRank: 14100,
    },
    cc: { rating: 1910, max: 1940, stars: 4, solved: 248, contests: 24 },
    oss: {
      handle: "rohan-builds",
      totalPrs: 37,
      mergedPrs: 32,
      openPrs: 3,
      contributions365d: 785,
      publicRepos: 32,
      followers: 178,
      following: 52,
    },
    seed: 7,
  },
  {
    id: "st-8",
    slug: "meera-rathore",
    fullName: "Meera Rathore",
    campusKey: "jagannath-university",
    campusName: "Jagannath University",
    yearOfStudy: 2,
    track: "Algorithms & Systems Security",
    bio: "Focused on competitive programming, cryptography, and secure web engineering.",
    skills: ["C++", "Rust", "Python", "Security"],
    cf: { rating: 1820, max: 1848, rank: "Expert", solved: 495, contests: 46, delta: 29 },
    lc: {
      rating: 2045,
      max: 2070,
      badge: "Guardian",
      easy: 184,
      med: 318,
      hard: 118,
      contests: 34,
      globalRank: 9200,
    },
    cc: { rating: 1985, max: 2010, stars: 4, solved: 290, contests: 27 },
    oss: {
      handle: "meera-sec",
      totalPrs: 21,
      mergedPrs: 18,
      openPrs: 2,
      contributions365d: 510,
      publicRepos: 22,
      followers: 112,
      following: 36,
    },
    seed: 8,
  },
  {
    id: "st-9",
    slug: "vikram-joshi",
    fullName: "Vikram Joshi",
    campusKey: "jagannath-university",
    campusName: "Jagannath University",
    yearOfStudy: 1,
    track: "Web & Mobile Engineering",
    bio: "First-year builder shipping React Native apps and contributing fixes to open-source docs and UI kits.",
    skills: ["TypeScript", "React", "React Native", "Tailwind CSS"],
    cf: { rating: 1385, max: 1410, rank: "Pupil", solved: 162, contests: 15, delta: 22 },
    lc: {
      rating: 1690,
      max: 1715,
      badge: "Consistent",
      easy: 120,
      med: 148,
      hard: 31,
      contests: 14,
      globalRank: 54200,
    },
    cc: { rating: 1620, max: 1640, stars: 3, solved: 135, contests: 12 },
    oss: {
      handle: "vikram-ui",
      totalPrs: 18,
      mergedPrs: 15,
      openPrs: 2,
      contributions365d: 445,
      publicRepos: 17,
      followers: 76,
      following: 39,
    },
    seed: 9,
  },
];

function createProfileFromSpec(spec: StudentSeedSpec): SampleStudentRecord {
  const lcTotal = spec.lc.easy + spec.lc.med + spec.lc.hard;
  const profile: StudentMemberProfile = {
    isOwn: false,
    studentId: spec.id,
    profileSlug: spec.slug,
    fullName: `${spec.fullName} (Dev Sample)`,
    campusLabel: spec.campusName,
    batchLabel: `B.Tech CSE 202${7 - spec.yearOfStudy}–202${11 - spec.yearOfStudy}`,
    yearOfStudy: spec.yearOfStudy,
    track: spec.track,
    about: {
      bio: spec.bio,
      skills: spec.skills,
      interests: ["Open Source", "Competitive Programming", "Hackathons"],
    },
    links: [
      { platform: "github", label: "GitHub", url: `https://github.com/${spec.oss.handle}` },
      {
        platform: "codeforces",
        label: "Codeforces",
        url: `https://codeforces.com/profile/${spec.slug}`,
      },
      { platform: "leetcode", label: "LeetCode", url: `https://leetcode.com/u/${spec.slug}` },
      {
        platform: "codechef",
        label: "CodeChef",
        url: `https://www.codechef.com/users/${spec.slug}`,
      },
    ],
    coding: [
      {
        platform: "codeforces",
        handle: `${spec.slug}_cf`,
        profileUrl: `https://codeforces.com/profile/${spec.slug}`,
        state: "ok",
        rating: spec.cf.rating,
        maxRating: spec.cf.max,
        rankTitle: spec.cf.rank,
        stars: null,
        solvedTotal: spec.cf.solved,
        solvedEasy: null,
        solvedMedium: null,
        solvedHard: null,
        contestsCount: spec.cf.contests,
        globalRank: Math.max(1200, Math.round(45000 - spec.cf.rating * 18)),
        streakCurrent: 4 + (spec.seed % 9),
        streakMax: 18 + (spec.seed % 15),
        lastContestDelta: spec.cf.delta,
        problemPoints: null,
        source: "api",
        asOf: daysAgo(0),
        lastSuccessAt: daysAgo(0),
        history: buildHistory(spec.cf.rating, 380, spec.cf.solved, 220, spec.seed * 10 + 1),
        activityHeatmap: buildSampleHeatmap(spec.seed * 10 + 1, 0.5),
      },
      {
        platform: "leetcode",
        handle: `${spec.slug}_lc`,
        profileUrl: `https://leetcode.com/u/${spec.slug}`,
        state: "manual_verified",
        rating: spec.lc.rating,
        maxRating: spec.lc.max,
        rankTitle: spec.lc.badge,
        stars: null,
        solvedTotal: lcTotal,
        solvedEasy: spec.lc.easy,
        solvedMedium: spec.lc.med,
        solvedHard: spec.lc.hard,
        contestsCount: spec.lc.contests,
        globalRank: spec.lc.globalRank,
        streakCurrent: 7 + (spec.seed % 14),
        streakMax: 32 + (spec.seed % 35),
        lastContestDelta: 18,
        problemPoints: lcTotal * 3,
        source: "manual",
        asOf: daysAgo(1),
        lastSuccessAt: daysAgo(1),
        history: buildHistory(spec.lc.rating, 320, lcTotal, 260, spec.seed * 10 + 2),
        activityHeatmap: buildSampleHeatmap(spec.seed * 10 + 2, 0.62),
      },
      {
        platform: "codechef",
        handle: `${spec.slug}_cc`,
        profileUrl: `https://www.codechef.com/users/${spec.slug}`,
        state: "manual_verified",
        rating: spec.cc.rating,
        maxRating: spec.cc.max,
        rankTitle: `${spec.cc.stars}★`,
        stars: spec.cc.stars,
        solvedTotal: spec.cc.solved,
        solvedEasy: null,
        solvedMedium: null,
        solvedHard: null,
        contestsCount: spec.cc.contests,
        globalRank: Math.max(1500, Math.round(35000 - spec.cc.rating * 14)),
        streakCurrent: 3 + (spec.seed % 7),
        streakMax: 15 + (spec.seed % 12),
        lastContestDelta: 15,
        problemPoints: null,
        source: "manual",
        asOf: daysAgo(2),
        lastSuccessAt: daysAgo(2),
        history: buildHistory(spec.cc.rating, 310, spec.cc.solved, 140, spec.seed * 10 + 3),
        activityHeatmap: buildSampleHeatmap(spec.seed * 10 + 3, 0.4),
      },
    ],
    openSource: {
      handle: spec.oss.handle,
      profileUrl: `https://github.com/${spec.oss.handle}`,
      ownershipVerified: true,
      state: "ok",
      lastSuccessAt: daysAgo(0),
      metrics: {
        totalQualifying: spec.oss.totalPrs,
        open: spec.oss.openPrs,
        merged: spec.oss.mergedPrs,
        closedUnmerged: Math.max(0, spec.oss.totalPrs - spec.oss.mergedPrs - spec.oss.openPrs),
        reposCount: Math.max(3, Math.round(spec.oss.totalPrs / 3)),
        orgsCount: Math.max(2, Math.round(spec.oss.totalPrs / 6)),
        lastPrAt: daysAgo(2),
        asOf: daysAgo(0),
      },
      activity: {
        contributions365d: spec.oss.contributions365d,
        restrictedContributions365d: 32,
        asOf: daysAgo(0),
      },
      activityHeatmap: buildSampleHeatmap(spec.seed * 10 + 4, 0.7),
      topOrganisations: [
        {
          login: "vercel",
          htmlUrl: "https://github.com/vercel",
          count: Math.max(2, Math.round(spec.oss.mergedPrs * 0.35)),
        },
        {
          login: "drizzle-team",
          htmlUrl: "https://github.com/drizzle-team",
          count: Math.max(1, Math.round(spec.oss.mergedPrs * 0.25)),
        },
      ],
      topRepositories: [
        {
          fullName: "vercel/next.js",
          htmlUrl: "https://github.com/vercel/next.js",
          count: Math.max(2, Math.round(spec.oss.mergedPrs * 0.35)),
        },
        {
          fullName: "drizzle-team/drizzle-orm",
          htmlUrl: "https://github.com/drizzle-team/drizzle-orm",
          count: Math.max(1, Math.round(spec.oss.mergedPrs * 0.25)),
        },
      ],
      publicProfile: {
        status: "ok",
        avatarUrl: `https://avatars.githubusercontent.com/u/${583230 + spec.seed}?v=4`,
        bio: spec.bio,
        publicReposCount: spec.oss.publicRepos,
        followers: spec.oss.followers,
        following: spec.oss.following,
        fetchedAt: daysAgo(0),
        repos: [
          {
            id: spec.seed * 100 + 1,
            name: `${spec.slug}-toolkit`,
            fullName: `${spec.oss.handle}/${spec.slug}-toolkit`,
            htmlUrl: `https://github.com/${spec.oss.handle}/${spec.slug}-toolkit`,
            description:
              "Developer CLI and observability utilities built at Mirai School of Technology.",
            language: spec.skills[0] ?? "TypeScript",
            stars: 24 + spec.seed * 9,
            forks: 4 + spec.seed * 2,
            isFork: false,
            updatedAt: daysAgo(1).toISOString(),
          },
          {
            id: spec.seed * 100 + 2,
            name: "campus-dsa-notes",
            fullName: `${spec.oss.handle}/campus-dsa-notes`,
            htmlUrl: `https://github.com/${spec.oss.handle}/campus-dsa-notes`,
            description: "Curated templates and contest write-ups for Codeforces and LeetCode.",
            language: "C++",
            stars: 16 + spec.seed * 5,
            forks: 3 + spec.seed,
            isFork: false,
            updatedAt: daysAgo(6).toISOString(),
          },
        ],
      },
    },
    certificates: [
      {
        id: `${spec.id}-cert-1`,
        title: "AWS Certified Cloud Practitioner",
        issuer: "Amazon Web Services",
        area: "Cloud Architecture",
        grade: "Score 870/1000",
        issuedOn: "2026-06-15",
        credentialId: `AWS-${spec.id.toUpperCase()}-001`,
        verificationUrl: "https://example.test/aws-verify",
      },
      {
        id: `${spec.id}-cert-2`,
        title: "Linux Foundation Open Source Contributor",
        issuer: "The Linux Foundation",
        area: "Open Source Engineering",
        grade: "Distinction",
        issuedOn: "2026-09-04",
        credentialId: `LF-${spec.id.toUpperCase()}-002`,
        verificationUrl: "https://example.test/lf-verify",
      },
    ],
    achievements: [
      {
        id: `${spec.id}-ach-1`,
        title: "ICPC Asia West Regionalist",
        description: `Represented ${spec.campusName} in the ICPC Asia West Regional Contest.`,
        issuer: "ICPC Foundation",
        eventName: "ICPC Asia West 2026",
        achievedOn: "2026-10-18",
        resultRank: `Rank ${30 + spec.seed * 6}`,
        category: "Competitive Programming",
        proofUrl: "https://example.test/icpc-proof",
        relatedUrl: null,
      },
    ],
    hackathons: [
      {
        id: `${spec.id}-hack-1`,
        title: `Smart India Hackathon 2026 — ${spec.campusName} Team`,
        eventName: "Smart India Hackathon 2026",
        organiser: "Ministry of Education Innovation Cell",
        level: "National",
        result: spec.seed % 2 === 1 ? "Winner (1st Place)" : "Finalist (Top 5)",
        eventDate: "2026-08-22",
        proofUrl: "https://example.test/sih-2026",
      },
    ],
    projects: [
      {
        id: `${spec.id}-proj-1`,
        title: `${spec.campusName} Smart Campus Portal`,
        shortDesc: "Real-time lab occupancy, event check-in, and student portfolio tracker.",
        longDesc:
          "Full-stack application with role-based access, Postgres analytics, and automated CSV exports.",
        category: "Web Application",
        role: "Lead Engineer",
        techTags: spec.skills.slice(0, 4),
        liveUrl: "https://example.test/campus-portal",
        repoUrl: `https://github.com/${spec.oss.handle}/${spec.slug}-toolkit`,
        demoVideoUrl: null,
        team: [{ name: spec.fullName, role: "Lead" }],
        startedOn: "2026-01-15",
        completedOn: "2026-05-20",
        verifiedAt: daysAgo(12),
      },
    ],
  };

  return {
    id: spec.id,
    slug: spec.slug,
    campusKey: spec.campusKey,
    campusName: spec.campusName,
    profile,
  };
}

export function getSampleStudents(): readonly SampleStudentRecord[] {
  return STUDENT_SPECS.map(createProfileFromSpec);
}
