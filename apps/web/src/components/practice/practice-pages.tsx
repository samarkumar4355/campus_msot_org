import Link from "next/link";

import styles from "./practice-theme.module.css";

import type { PracticeTrack } from "@/lib/practice-catalog";

import { PracticeTrackCover } from "@/components/practice/practice-track-cover";
import { ChevronRightIcon } from "@/components/ui/icons";

export function PracticeHub({ tracks }: { tracks: readonly PracticeTrack[] }) {
  const topicCount = tracks.reduce((total, track) => total + track.focusAreas.length, 0);

  return (
    <div
      className={`${styles.frame} mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8 sm:px-6 lg:px-8`}
    >
      <header
        className={`${styles.navyPanel} grid min-w-0 gap-8 rounded-card p-6 sm:p-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(17rem,0.8fr)] lg:items-center`}
      >
        <div className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <p
              className={`${styles.heroEyebrow} text-xs font-semibold tracking-[0.16em] uppercase`}
            >
              Campus MSOT · Interview practice
            </p>
            <span className="rounded-full border border-white/25 px-2.5 py-1 text-xs font-medium text-white">
              Curriculum preview
            </span>
          </div>
          <h1 className="max-w-3xl text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">
            Prepare to explain your thinking, not just your answer.
          </h1>
          <p className={`${styles.heroCopy} max-w-2xl text-base leading-relaxed`}>
            Explore a structured map of the topics behind technical interviews. The track outlines
            are ready to browse; original lessons and practice material are still being prepared.
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <Link
              href="#practice-tracks"
              className={`${styles.lightButton} rounded-control px-4 py-2 text-sm font-semibold no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
            >
              Browse the tracks
            </Link>
            <Link
              href="/practice/questions"
              className={`${styles.heroLink} rounded-sm text-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
            >
              See question-bank preview
            </Link>
          </div>
        </div>

        <section
          aria-labelledby="curriculum-process-title"
          className="min-w-0 border-t border-white/20 pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7"
        >
          <p className={`${styles.heroEyebrow} text-xs font-semibold tracking-[0.16em] uppercase`}>
            Curriculum intent
          </p>
          <h2 id="curriculum-process-title" className="mt-2 text-xl font-semibold">
            How the curriculum is designed
          </h2>
          <ol className="mt-5 space-y-4">
            {[
              ["01", "Understand the concept", "Build the fundamentals before adding complexity."],
              ["02", "Compare approaches", "Notice the trade-offs behind different solutions."],
              ["03", "Explain your reasoning", "Make decisions clear to an interviewer."],
            ].map(([number, title, description]) => (
              <li key={number} className="flex gap-3">
                <span className={`${styles.heroAccent} pt-0.5 text-xs font-semibold tabular-nums`}>
                  {number}
                </span>
                <span className="space-y-1">
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className={`${styles.heroCopy} block text-sm leading-relaxed`}>
                    {description}
                  </span>
                </span>
              </li>
            ))}
          </ol>
          <p
            className={`${styles.heroCopy} mt-5 border-t border-white/20 pt-4 text-xs leading-relaxed`}
          >
            This is a design preview, not a live lesson or practice session.
          </p>
        </section>
      </header>

      <section
        aria-label="Curriculum outline at a glance"
        className={`${styles.softPanel} grid grid-cols-2 gap-4 rounded-card border p-4 sm:grid-cols-3 sm:p-5`}
      >
        <div>
          <p className={`${styles.blueText} text-xs font-semibold tracking-[0.12em] uppercase`}>
            Learning map
          </p>
          <p className={`${styles.ink} mt-1 text-xl font-semibold`}>
            {tracks.length} planned tracks
          </p>
        </div>
        <div>
          <p className={`${styles.blueText} text-xs font-semibold tracking-[0.12em] uppercase`}>
            Current outline
          </p>
          <p className={`${styles.ink} mt-1 text-xl font-semibold`}>{topicCount} topic outlines</p>
        </div>
        <div className="col-span-2 border-t pt-3 sm:col-span-1 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
          <p className={`${styles.blueText} text-xs font-semibold tracking-[0.12em] uppercase`}>
            Content status
          </p>
          <p className={`${styles.ink} mt-1 text-base font-semibold`}>
            Original material in preparation
          </p>
        </div>
      </section>

      <section aria-labelledby="practice-tracks-title" className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <p className={`${styles.blueText} text-xs font-semibold tracking-[0.14em] uppercase`}>
              01 / Start with a subject
            </p>
            <h2
              id="practice-tracks-title"
              className={`${styles.ink} text-2xl font-semibold tracking-tight`}
            >
              Choose a track
            </h2>
            <p className={`${styles.muted} text-sm leading-relaxed`}>
              Each track links to a short outline of its planned subject areas. Choose the one that
              best matches what you want to review.
            </p>
          </div>
          <p className={`${styles.muted} text-sm`}>Select any track to browse its outline</p>
        </div>

        <ul
          id="practice-tracks"
          className="grid list-none grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          {tracks.map((track) => (
            <li key={track.slug} className="min-w-0">
              <Link
                href={`/practice/${track.slug}`}
                className={`${styles.card} group flex h-full min-w-0 flex-col rounded-card border p-5 no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
              >
                <PracticeTrackCover track={track} />
                <span className={`${styles.ink} mt-5 block text-lg leading-snug font-semibold`}>
                  {track.title}
                </span>
                <span className={`${styles.muted} mt-2 block flex-1 text-sm leading-relaxed`}>
                  {track.description}
                </span>
                <span
                  className={`${styles.divider} mt-5 flex items-center justify-between gap-3 border-t pt-4`}
                >
                  <span className={`${styles.muted} text-xs`}>
                    {track.focusAreas.length} topic outlines
                  </span>
                  <span
                    className={`${styles.blueText} inline-flex items-center gap-1 text-sm font-semibold`}
                  >
                    Explore
                    <ChevronRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="practice-explore-title" className="space-y-5">
        <div className="max-w-2xl space-y-2">
          <p className={`${styles.blueText} text-xs font-semibold tracking-[0.14em] uppercase`}>
            02 / Other ways to explore
          </p>
          <h2
            id="practice-explore-title"
            className={`${styles.ink} text-2xl font-semibold tracking-tight`}
          >
            More ways to explore
          </h2>
          <p className={`${styles.muted} text-sm leading-relaxed`}>
            These areas are being shaped alongside the track outlines. Their content is not
            available yet.
          </p>
        </div>
        <ul className="grid list-none gap-4 md:grid-cols-2">
          <li>
            <Link
              href="/practice/questions"
              className={`${styles.card} group flex h-full min-h-36 flex-col rounded-card border p-5 no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
            >
              <span
                className={`${styles.blueText} text-xs font-semibold tracking-[0.12em] uppercase`}
              >
                Question bank · preview
              </span>
              <span className={`${styles.ink} mt-2 text-lg font-semibold`}>Question bank</span>
              <span className={`${styles.muted} mt-2 flex-1 text-sm leading-relaxed`}>
                See the planned subjects for coding, concepts, and short-answer practice. No
                questions or answer keys are published.
              </span>
              <span
                className={`${styles.blueText} mt-4 inline-flex items-center gap-1 text-sm font-semibold`}
              >
                Browse subject outlines
                <ChevronRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          </li>
          <li>
            <Link
              href="/practice/roadmaps"
              className={`${styles.card} group flex h-full min-h-36 flex-col rounded-card border p-5 no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
            >
              <span
                className={`${styles.blueText} text-xs font-semibold tracking-[0.12em] uppercase`}
              >
                Role paths · preview
              </span>
              <span className={`${styles.ink} mt-2 text-lg font-semibold`}>Role roadmaps</span>
              <span className={`${styles.muted} mt-2 flex-1 text-sm leading-relaxed`}>
                Review the roles the learning paths are planned to support. No steps or progress
                tracking are available yet.
              </span>
              <span
                className={`${styles.blueText} mt-4 inline-flex items-center gap-1 text-sm font-semibold`}
              >
                Browse planned roles
                <ChevronRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          </li>
        </ul>
      </section>

      <p
        className={`${styles.softPanel} ${styles.muted} rounded-control border-l-4 p-4 text-sm leading-relaxed`}
      >
        This public curriculum preview contains topic outlines only. Lessons, questions, progress,
        and code execution will appear only after they are ready and approved.
      </p>
    </div>
  );
}

export function PracticeTrackPreview({ track }: { track: PracticeTrack }) {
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
              {track.title}
            </span>
          </li>
        </ol>
      </nav>

      <header
        className={`${styles.navyPanel} grid min-w-0 gap-6 rounded-card p-6 sm:p-8 md:grid-cols-[minmax(0,1fr)_15rem] md:items-end`}
      >
        <div className="min-w-0 space-y-4">
          <span
            className={`${styles.heroPill} inline-flex rounded-full px-3 py-1 text-xs font-medium`}
          >
            Track outline · preview
          </span>
          <h1 className="max-w-3xl text-3xl leading-tight font-semibold tracking-tight sm:text-4xl [overflow-wrap:anywhere]">
            {track.title}
          </h1>
          <p className={`${styles.heroCopy} max-w-2xl text-base leading-relaxed`}>
            {track.description}
          </p>
        </div>
        <aside className="border-t border-white/20 pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-5">
          <p className={`${styles.heroEyebrow} text-xs font-semibold tracking-[0.12em] uppercase`}>
            Current outline
          </p>
          <p className="mt-1 text-2xl font-semibold">{track.focusAreas.length} topic outlines</p>
          <p className={`${styles.heroCopy} mt-1 text-sm leading-relaxed`}>
            Topic descriptions only. Lesson content is not published.
          </p>
        </aside>
      </header>

      <section aria-label="Track topic outlines" className="space-y-5">
        <div className="max-w-2xl space-y-2">
          <p className={`${styles.blueText} text-xs font-semibold tracking-[0.14em] uppercase`}>
            Explore the outline
          </p>
          <h2
            id="track-focus-title"
            className={`${styles.ink} text-2xl font-semibold tracking-tight`}
          >
            Planned focus areas
          </h2>
          <p className={`${styles.muted} text-sm leading-relaxed`}>
            Open any topic to read its short overview. The detailed lessons and exercises are still
            being prepared.
          </p>
        </div>
        <ol className="grid list-none gap-3 md:grid-cols-2">
          {track.focusAreas.map((topic, index) => (
            <li key={topic.slug}>
              <Link
                href={`/practice/${track.slug}/${topic.slug}`}
                className={`${styles.card} group flex h-full min-h-36 gap-4 rounded-card border p-5 no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
              >
                <span
                  className={`${styles.blueTile} grid size-9 shrink-0 place-items-center rounded-control text-xs font-semibold tabular-nums`}
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`${styles.ink} block text-base font-semibold leading-snug`}>
                    {topic.title}
                  </span>
                  <span className={`${styles.muted} mt-2 block text-sm leading-relaxed`}>
                    {topic.description}
                  </span>
                  <span
                    className={`${styles.blueText} mt-4 inline-flex items-center gap-1 text-sm font-semibold`}
                  >
                    Read topic outline
                    <ChevronRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-labelledby="track-next-title"
        className={`${styles.softPanel} grid gap-4 rounded-card border p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center`}
      >
        <div className="space-y-1">
          <h2 id="track-next-title" className={`${styles.ink} text-base font-semibold`}>
            What comes next
          </h2>
          <p className={`${styles.muted} text-sm leading-relaxed`}>
            Original explanations, worked examples, and interview questions will be added after
            review.
          </p>
        </div>
        <Link
          href="/practice/questions"
          className={`${styles.blueText} rounded-sm text-sm font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
        >
          Question bank preview
        </Link>
      </section>

      <p
        className={`${styles.softPanel} ${styles.muted} rounded-control border-l-4 p-4 text-sm leading-relaxed`}
      >
        Lessons, practice questions, and progress tools are not published in this preview.
      </p>
    </div>
  );
}
