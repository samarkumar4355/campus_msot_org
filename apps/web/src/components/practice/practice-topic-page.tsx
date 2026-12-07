import Link from "next/link";

import styles from "./practice-theme.module.css";

import type { PracticeTopic, PracticeTrack } from "@/lib/practice-catalog";

import { ChevronRightIcon } from "@/components/ui/icons";

export function PracticeTopicPreview({
  track,
  topic,
}: {
  track: PracticeTrack;
  topic: PracticeTopic;
}) {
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
            <Link
              href={`/practice/${track.slug}`}
              className={`${styles.blueText} rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
            >
              {track.title}
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <span aria-current="page" className={`${styles.ink} font-medium`}>
              {topic.title}
            </span>
          </li>
        </ol>
      </nav>

      <header
        className={`${styles.navyPanel} grid min-w-0 gap-6 rounded-card p-6 sm:p-8 md:grid-cols-[minmax(0,1fr)_16rem] md:items-end`}
      >
        <div className="min-w-0 space-y-4">
          <span
            className={`${styles.heroPill} inline-flex rounded-full px-3 py-1 text-xs font-medium`}
          >
            Topic outline · preview
          </span>
          <h1 className="max-w-3xl text-3xl leading-tight font-semibold tracking-tight sm:text-4xl [overflow-wrap:anywhere]">
            {topic.title}
          </h1>
          <p className={`${styles.heroCopy} max-w-2xl text-base leading-relaxed`}>
            {topic.description}
          </p>
        </div>
        <aside className="border-t border-white/20 pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-5">
          <p className={`${styles.heroEyebrow} text-xs font-semibold tracking-[0.12em] uppercase`}>
            Part of this track
          </p>
          <p
            className={`${styles.heroPill} mt-2 inline-flex rounded-control px-3 py-2 text-sm font-semibold`}
          >
            {track.title}
          </p>
          <p className={`${styles.heroCopy} mt-3 text-sm leading-relaxed`}>
            This topic is an outline only. No lesson or attempt is available here.
          </p>
        </aside>
      </header>

      <section aria-label="Planned lesson structure" className="space-y-5">
        <div className="max-w-2xl space-y-2">
          <p className={`${styles.blueText} text-xs font-semibold tracking-[0.14em] uppercase`}>
            Topic overview
          </p>
          <h2 className={`${styles.ink} text-2xl font-semibold tracking-tight`}>
            A lesson structure in planning
          </h2>
          <p className={`${styles.muted} text-sm leading-relaxed`}>
            When content is approved, this topic is planned to include:
          </p>
        </div>
        <ul className="grid list-none gap-3 md:grid-cols-3">
          {[
            [
              "01",
              "Concept overview",
              "A clear explanation of the ideas and terminology behind this topic.",
            ],
            ["02", "Worked examples", "Examples that help connect the concepts to practical use."],
            [
              "03",
              "Practice questions",
              "Original prompts for applying the topic and explaining your approach.",
            ],
          ].map(([number, title, description]) => (
            <li
              key={number}
              className={`${styles.card} flex min-w-0 flex-col rounded-card border p-5`}
            >
              <span
                className={`${styles.blueTile} grid size-9 place-items-center rounded-control text-xs font-semibold tabular-nums`}
              >
                {number}
              </span>
              <h3 className={`${styles.ink} mt-4 text-base font-semibold`}>{title}</h3>
              <p className={`${styles.muted} mt-2 flex-1 text-sm leading-relaxed`}>{description}</p>
              <span
                className={`${styles.previewPill} mt-4 inline-flex w-fit rounded-full border px-2.5 py-1 text-xs font-medium`}
              >
                Not published
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="topic-next-title"
        className={`${styles.softPanel} grid gap-4 rounded-card border p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center`}
      >
        <div className="space-y-1">
          <h2 id="topic-next-title" className={`${styles.ink} text-base font-semibold`}>
            Keep exploring the outline
          </h2>
          <p className={`${styles.muted} text-sm leading-relaxed`}>
            Browse the other planned areas in {track.title}. Topic progress is not being recorded.
          </p>
        </div>
        <Link
          href={`/practice/${track.slug}`}
          className={`${styles.blueText} inline-flex items-center gap-1 rounded-sm text-sm font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
        >
          View all topic outlines
          <ChevronRightIcon className="size-4" />
        </Link>
      </section>

      <p
        className={`${styles.softPanel} ${styles.muted} rounded-control border-l-4 p-4 text-sm leading-relaxed`}
      >
        Lesson content, examples, and practice questions are not published yet. You are viewing a
        curriculum preview; no progress is being tracked.
      </p>
    </div>
  );
}
