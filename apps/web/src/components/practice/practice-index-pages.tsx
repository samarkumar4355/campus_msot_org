import Link from "next/link";

import styles from "./practice-theme.module.css";

import type { PracticeTrack } from "@/lib/practice-catalog";

import { PracticeTrackCover } from "@/components/practice/practice-track-cover";
import { ChevronRightIcon } from "@/components/ui/icons";

export function PracticeQuestionsPreview({ tracks }: { tracks: readonly PracticeTrack[] }) {
  const topicCount = tracks.reduce((total, track) => total + track.focusAreas.length, 0);

  return (
    <div
      className={`${styles.frame} mx-auto flex w-full max-w-5xl flex-col gap-7 px-4 py-8 sm:px-6 lg:px-8`}
    >
      <nav aria-label="Breadcrumb">
        <ol className={`${styles.muted} flex flex-wrap items-center gap-2 text-sm`}>
          <li>
            <Link
              href="/practice"
              className={`${styles.blueText} rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
            >
              Practice
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <span aria-current="page" className={`${styles.ink} font-medium`}>
              Question bank
            </span>
          </li>
        </ol>
      </nav>

      <header className={`${styles.navyPanel} space-y-4 rounded-card p-6 sm:p-8`}>
        <span
          className={`${styles.heroPill} inline-flex rounded-full px-3 py-1 text-xs font-medium`}
        >
          Question bank · preview
        </span>
        <h1 className="max-w-3xl text-3xl leading-tight font-semibold tracking-tight sm:text-4xl [overflow-wrap:anywhere]">
          Practice questions
        </h1>
        <p className={`${styles.heroCopy} max-w-2xl text-base leading-relaxed`}>
          Browse the planned subject areas for coding, concepts, and short-answer practice. Original
          questions and answer explanations are not published yet.
        </p>
        <p className={`${styles.heroAccent} text-sm font-medium`}>
          {tracks.length} tracks · {topicCount} topic outlines
        </p>
      </header>

      <section aria-label="Subjects in the question-bank preview" className="space-y-5">
        <div className="max-w-2xl space-y-2">
          <p className={`${styles.blueText} text-xs font-semibold tracking-[0.14em] uppercase`}>
            Browse the outline
          </p>
          <h2
            id="question-topics-title"
            className={`${styles.ink} text-2xl font-semibold tracking-tight`}
          >
            Subjects by track
          </h2>
          <p className={`${styles.muted} text-sm leading-relaxed`}>
            Choose a track to see its topic outlines. This preview does not contain a searchable
            question catalogue.
          </p>
        </div>
        <ul className="grid list-none gap-3 md:grid-cols-2">
          {tracks.map((track, index) => (
            <li key={track.slug}>
              <Link
                href={`/practice/${track.slug}`}
                className={`${styles.card} group flex h-full min-w-0 flex-col rounded-card border p-5 no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
              >
                <PracticeTrackCover
                  track={track}
                  eager={index === 0}
                  sizes="(max-width: 639px) calc(100vw - 74px), (max-width: 767px) calc(100vw - 90px), (max-width: 1023px) calc(50vw - 72px), 432px"
                />
                <span className="min-w-0 flex-1">
                  <span className={`${styles.ink} block text-base font-semibold`}>
                    {track.title}
                  </span>
                  <span className={`${styles.muted} mt-2 block text-sm leading-relaxed`}>
                    {track.focusAreas.map((topic) => topic.title).join(" · ")}
                  </span>
                  <span
                    className={`${styles.divider} mt-4 flex items-center justify-between gap-3 border-t pt-3`}
                  >
                    <span className={`${styles.muted} text-xs`}>
                      {track.focusAreas.length} topic outlines · questions not published
                    </span>
                    <span
                      className={`${styles.blueText} inline-flex shrink-0 items-center gap-1 text-sm font-semibold`}
                    >
                      View
                      <ChevronRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <p
        className={`${styles.softPanel} ${styles.muted} rounded-control border-l-4 p-4 text-sm leading-relaxed`}
      >
        No questions, answer keys, or attempt tracking are available in this preview.
      </p>
    </div>
  );
}

export function PracticeRoadmapsPreview() {
  const plannedRoadmaps = [
    {
      title: "Frontend developer",
      focus: "Browser fundamentals, interface architecture, and accessible web experiences.",
    },
    {
      title: "Backend developer",
      focus: "APIs, data modelling, and the choices behind dependable services.",
    },
    {
      title: "Full-stack developer",
      focus: "How browser experiences connect to application and data layers.",
    },
    {
      title: "Software engineer",
      focus: "A broad foundation across problem solving, systems, and software design.",
    },
    {
      title: "AI / ML engineer",
      focus: "A planned introduction to Python, data, and machine-learning fundamentals.",
    },
  ];

  return (
    <div
      className={`${styles.frame} mx-auto flex w-full max-w-5xl flex-col gap-7 px-4 py-8 sm:px-6 lg:px-8`}
    >
      <nav aria-label="Breadcrumb">
        <ol className={`${styles.muted} flex flex-wrap items-center gap-2 text-sm`}>
          <li>
            <Link
              href="/practice"
              className={`${styles.blueText} rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
            >
              Practice
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <span aria-current="page" className={`${styles.ink} font-medium`}>
              Roadmaps
            </span>
          </li>
        </ol>
      </nav>

      <header className={`${styles.navyPanel} space-y-4 rounded-card p-6 sm:p-8`}>
        <span
          className={`${styles.heroPill} inline-flex rounded-full px-3 py-1 text-xs font-medium`}
        >
          Role paths · preview
        </span>
        <h1 className="max-w-3xl text-3xl leading-tight font-semibold tracking-tight sm:text-4xl [overflow-wrap:anywhere]">
          Role-based learning paths
        </h1>
        <p className={`${styles.heroCopy} max-w-2xl text-base leading-relaxed`}>
          These role outlines show the areas a future roadmap may connect. The order, milestones,
          and learning activities are not published yet.
        </p>
      </header>

      <section aria-label="Role paths in planning" className="space-y-5">
        <div className="max-w-2xl space-y-2">
          <p className={`${styles.blueText} text-xs font-semibold tracking-[0.14em] uppercase`}>
            Learning paths
          </p>
          <h2
            id="planned-roadmaps-title"
            className={`${styles.ink} text-2xl font-semibold tracking-tight`}
          >
            Designed around future roles
          </h2>
          <p className={`${styles.muted} text-sm leading-relaxed`}>
            These are planning themes, not completed curricula. Each role will need reviewed content
            before a step-by-step path is available.
          </p>
        </div>
        <ul className="grid list-none gap-3 md:grid-cols-2">
          {plannedRoadmaps.map((roadmap, index) => (
            <li
              key={roadmap.title}
              className={`${styles.card} flex min-w-0 gap-4 rounded-card border p-5`}
            >
              <span
                className={`${styles.blueTile} grid size-9 shrink-0 place-items-center rounded-control text-xs font-semibold tabular-nums`}
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`${styles.ink} text-base font-semibold`}>{roadmap.title}</span>
                  <span
                    className={`${styles.previewPill} inline-flex rounded-full border px-2.5 py-1 text-xs font-medium`}
                  >
                    Planned
                  </span>
                </span>
                <span className={`${styles.muted} mt-2 block text-sm leading-relaxed`}>
                  {roadmap.focus}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <p
        className={`${styles.softPanel} ${styles.muted} rounded-control border-l-4 p-4 text-sm leading-relaxed`}
      >
        No step-by-step plans or progress tracking are published. Role names and focus areas are
        planning notes only.
      </p>
    </div>
  );
}
