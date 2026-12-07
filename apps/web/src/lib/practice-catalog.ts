export interface PracticeTopic {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
}

export interface PracticeTrack {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly focusAreas: readonly PracticeTopic[];
}

export const PRACTICE_TRACKS = [
  {
    slug: "dsa",
    title: "Data Structures & Algorithms",
    description:
      "Build a steady problem-solving method, from choosing a data structure to explaining trade-offs.",
    focusAreas: [
      {
        slug: "arrays-and-strings",
        title: "Arrays and strings",
        description:
          "Explore sequence operations, indexing, and the trade-offs behind common traversal patterns.",
      },
      {
        slug: "trees-and-graphs",
        title: "Trees and graphs",
        description:
          "Build a foundation for representing relationships and reasoning about connected structures.",
      },
      {
        slug: "complexity-and-problem-solving-patterns",
        title: "Complexity and problem-solving patterns",
        description:
          "Compare approaches by the time and space they require, then explain why one fits the problem.",
      },
    ],
  },
  {
    slug: "cs-fundamentals",
    title: "CS Fundamentals",
    description:
      "Review the concepts interviewers use to understand how you reason about software systems.",
    focusAreas: [
      {
        slug: "operating-systems",
        title: "Operating systems",
        description:
          "Review processes, threads, memory, and the responsibilities an operating system coordinates.",
      },
      {
        slug: "networking",
        title: "Networking",
        description:
          "Trace how applications communicate across network layers and common transport protocols.",
      },
      {
        slug: "object-oriented-design",
        title: "Object-oriented design",
        description:
          "Discuss how responsibilities, interfaces, and composition shape maintainable software.",
      },
    ],
  },
  {
    slug: "web",
    title: "Web Development",
    description:
      "Explore the browser, HTTP, and the building blocks behind dependable web applications.",
    focusAreas: [
      {
        slug: "browser-fundamentals",
        title: "Browser fundamentals",
        description:
          "Understand how browser rendering, the DOM, and client-side execution fit together.",
      },
      {
        slug: "http-and-apis",
        title: "HTTP and APIs",
        description:
          "Read request and response behavior, status codes, and the contracts behind web APIs.",
      },
      {
        slug: "frontend-architecture",
        title: "Frontend architecture",
        description:
          "Reason about component boundaries, state ownership, and accessible user interactions.",
      },
    ],
  },
  {
    slug: "system-design",
    title: "System Design",
    description:
      "Practice framing requirements, comparing approaches, and communicating system trade-offs.",
    focusAreas: [
      {
        slug: "requirements-and-constraints",
        title: "Requirements and constraints",
        description:
          "Clarify functional needs and operating constraints before selecting a system design.",
      },
      {
        slug: "data-and-service-boundaries",
        title: "Data and service boundaries",
        description:
          "Consider how APIs, storage, and ownership boundaries affect a system's shape.",
      },
      {
        slug: "reliability-trade-offs",
        title: "Reliability trade-offs",
        description:
          "Compare ways to handle failure, availability, consistency, and operational complexity.",
      },
    ],
  },
  {
    slug: "databases",
    title: "Databases",
    description:
      "Strengthen your understanding of data modelling, queries, and the choices behind storage systems.",
    focusAreas: [
      {
        slug: "relational-modelling",
        title: "Relational modelling",
        description:
          "Represent entities and relationships with tables, keys, and constraints that preserve meaning.",
      },
      {
        slug: "indexes-and-queries",
        title: "Indexes and queries",
        description: "Explore how query shape and indexes influence data access and performance.",
      },
      {
        slug: "transactions",
        title: "Transactions",
        description:
          "Understand atomic changes, isolation, and the guarantees databases provide to applications.",
      },
    ],
  },
  {
    slug: "aptitude",
    title: "Aptitude & Puzzles",
    description:
      "Work through structured reasoning approaches for quantitative and logic-based questions.",
    focusAreas: [
      {
        slug: "quantitative-reasoning",
        title: "Quantitative reasoning",
        description:
          "Break numerical questions into clear assumptions, calculations, and a reasoned conclusion.",
      },
      {
        slug: "logic-and-patterns",
        title: "Logic and patterns",
        description:
          "Look for constraints and relationships that help make a logic problem tractable.",
      },
      {
        slug: "explaining-your-approach",
        title: "Explaining your approach",
        description:
          "Communicate assumptions and intermediate reasoning so others can follow your solution.",
      },
    ],
  },
] as const satisfies readonly PracticeTrack[];

export function getPracticeTrack(slug: string): PracticeTrack | undefined {
  return PRACTICE_TRACKS.find((track) => track.slug === slug);
}

export function getPracticeTopic(
  categorySlug: string,
  topicSlug: string,
): { readonly track: PracticeTrack; readonly topic: PracticeTopic } | undefined {
  const track = getPracticeTrack(categorySlug);
  const topic = track?.focusAreas.find((area) => area.slug === topicSlug);

  return track && topic ? { track, topic } : undefined;
}
