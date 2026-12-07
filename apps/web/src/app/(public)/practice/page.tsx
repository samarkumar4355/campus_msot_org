import Link from "next/link";

import { StatusChip } from "@/components/ui/status-chip";
import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const metadata = {
  title: "Interview Practice",
};

const PLANNED_AREAS = [
  {
    title: "Topic Library & Roadmaps",
    detail: "Structured DSA, CS fundamentals, web, databases, system design, and role roadmaps.",
  },
  {
    title: "Question Bank & Online IDE",
    detail: "MCQ, short-answer, and coding problems with an isolated code execution runner.",
  },
  {
    title: "Free Mock Tests & Contests",
    detail: "Topic-wise and full-length practice tests plus public coding contests.",
  },
] as const;

/**
 * Honest public placeholder for the deferred Interview Practice milestone (prompts.md §12.1,
 * ADR-0006). Contains zero fake IDE, contest, or non-functional interactive controls.
 */
export default async function PracticePlaceholderPage() {
  await enforceSuperAdminMfaSetup();

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 py-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold">Interview Practice</h1>
        <StatusChip tone="info">Coming in a later milestone</StatusChip>
      </div>

      <p className="max-w-prose text-base text-text-muted">
        Interview Practice will be completely free to use with no login required. This milestone is
        scheduled separately after the core campus portal is complete.
      </p>

      <section
        aria-label="Planned Interview Practice modules"
        className="grid gap-4 sm:grid-cols-3"
      >
        {PLANNED_AREAS.map((area) => (
          <div
            key={area.title}
            className="flex flex-col gap-2 rounded-card border border-border-subtle bg-card-bg p-4"
          >
            <h2 className="text-base font-semibold">{area.title}</h2>
            <p className="text-sm text-text-muted">{area.detail}</p>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap gap-4 text-sm">
        <Link href="/" className="font-medium text-accent-text underline">
          Return to Campus MSOT home
        </Link>
      </div>
    </div>
  );
}
