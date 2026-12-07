/**
 * DEMO dataset definition for `seed:dev` (plan.md §9.3 seed defaults, CR-12, G5).
 * Everything here is synthetic. Emails use the reserved `.test` TLD; names are "DEMO Student NNN".
 * Platform handles use the `msot-demo-NNN` pattern; they are NOT checked against real platforms and
 * may coincide with a real account, so ownership is never marked verified.
 */

export const DEMO_STUDENT_DOMAIN = "students.mirai.test";
export const DEMO_STAFF_DOMAIN = "staff.mirai.test";

export const DEMO_CAMPUSES = [
  { slug: "ghaziabad", name: "Ghaziabad", city: "Ghaziabad", state: "Uttar Pradesh" },
  // CR-12 / OQ-02b: the campus name awaits owner confirmation.
  {
    slug: "bangalore",
    name: "Rathinam · Bangalore (confirm)",
    city: "Bangalore",
    state: "Karnataka",
  },
  { slug: "jaipur", name: "Jaipur", city: "Jaipur", state: "Rajasthan" },
] as const;

export type DemoCampusSlug = (typeof DEMO_CAMPUSES)[number]["slug"];

export const DEMO_SESSION = { label: "2026-27", startsOn: "2026-07-01", endsOn: "2027-06-30" };

export const DEMO_PROGRAM = { code: "BTECH-CSE", name: "B.Tech CSE (DEMO)", durationYears: 4 };

/** Batches in seeding order; 60 students each (300 in total). `yearOfStudy` is for 2026-27. */
export const DEMO_BATCHES: ReadonlyArray<{
  campus: DemoCampusSlug;
  startYear: number;
  yearOfStudy: number;
}> = [
  { campus: "ghaziabad", startYear: 2026, yearOfStudy: 1 },
  { campus: "ghaziabad", startYear: 2025, yearOfStudy: 2 },
  { campus: "bangalore", startYear: 2026, yearOfStudy: 1 },
  { campus: "bangalore", startYear: 2025, yearOfStudy: 2 },
  { campus: "jaipur", startYear: 2026, yearOfStudy: 1 },
];

export const DEMO_SECTIONS = ["A", "B"] as const;
export const DEMO_STUDENTS_PER_BATCH = 60;

export const DEMO_CLUBS = [
  {
    slug: "kaizen-tech",
    name: "Kaizen Tech (DEMO)",
    category: "technical" as const,
    description: "DEMO club for engineering projects, coding sessions, and open-source sprints.",
  },
  {
    slug: "nexcell",
    name: "Nexcell (DEMO)",
    category: "entrepreneurship" as const,
    description: "DEMO club for product building, startups, and campus innovation.",
  },
  {
    slug: "khel-society",
    name: "Khel Society (DEMO)",
    category: "sports" as const,
    description: "DEMO club for athletics, team tournaments, and campus fitness.",
  },
  {
    slug: "malhar",
    name: "Malhar (DEMO)",
    category: "cultural" as const,
    description: "DEMO club for music, theatre, design, and campus cultural showcases.",
  },
] as const;

const SKILL_POOL = [
  "TypeScript",
  "Python",
  "Java",
  "C++",
  "React",
  "Node.js",
  "SQL",
  "Git",
  "Linux",
  "Data Structures",
] as const;
const TRACKS = ["Full-stack", "Backend", "Data", "Systems"] as const;

export interface DemoStudent {
  n: number;
  batchIndex: number;
  section: (typeof DEMO_SECTIONS)[number];
  rollNo: string;
  fullName: string;
  officialEmail: string;
  profile: {
    bio: string | null;
    skills: string[];
    interests: string[];
    track: string | null;
    githubUrl: string | null;
    linkedinUrl: string | null;
    resumeUrl: string | null;
    portfolioUrl: string | null;
  };
  accounts: Array<{
    platform: "github" | "codeforces" | "leetcode";
    handle: string;
    profileUrl: string;
  }>;
}

const pad = (n: number) => n.toString().padStart(3, "0");

/** Deterministic student N in the chosen DEMO size (default 300). */
export function demoStudent(n: number, studentsPerBatch = DEMO_STUDENTS_PER_BATCH): DemoStudent {
  if (
    !Number.isInteger(n) ||
    n < 1 ||
    !Number.isInteger(studentsPerBatch) ||
    studentsPerBatch < 1 ||
    n > studentsPerBatch * DEMO_BATCHES.length
  )
    throw new RangeError("Invalid DEMO student index or batch size.");
  const batchIndex = Math.floor((n - 1) / studentsPerBatch);
  const nnn = pad(n);
  const handle = `msot-demo-${nnn}`;
  const filled = n % 2 === 0; // about half have an "About" section
  const linked = n % 10 === 0; // every 10th has links and a few platform handles

  return {
    n,
    batchIndex,
    section: n % 2 === 1 ? "A" : "B",
    rollNo: `DEMO-${nnn}`,
    fullName: `DEMO Student ${nnn}`,
    officialEmail: `demo.student${nnn}@${DEMO_STUDENT_DOMAIN}`,
    profile: {
      bio: filled ? `DEMO profile ${nnn}. Synthetic data for local development.` : null,
      skills: filled ? [SKILL_POOL[n % 10]!, SKILL_POOL[(n + 3) % 10]!] : [],
      interests: filled ? ["Open source"] : [],
      track: filled ? TRACKS[n % TRACKS.length]! : null,
      githubUrl: linked ? `https://github.com/${handle}` : null,
      linkedinUrl: linked ? `https://www.linkedin.com/in/${handle}` : null,
      resumeUrl: linked ? `https://resume.example.test/${handle}` : null,
      portfolioUrl: n % 20 === 0 ? `https://portfolio.example.test/${handle}` : null,
    },
    accounts: linked
      ? [
          { platform: "github", handle, profileUrl: `https://github.com/${handle}` },
          {
            platform: "codeforces",
            handle,
            profileUrl: `https://codeforces.com/profile/${handle}`,
          },
          ...(n % 30 === 0
            ? [
                {
                  platform: "leetcode" as const,
                  handle,
                  profileUrl: `https://leetcode.com/u/${handle}/`,
                },
              ]
            : []),
        ]
      : [],
  };
}

export const DEMO_STUDENT_COUNT = DEMO_BATCHES.length * DEMO_STUDENTS_PER_BATCH;
