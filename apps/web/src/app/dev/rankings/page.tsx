import Link from "next/link";

import { DevSampleBanner } from "../_components/dev-sample";
import {
  getSampleStudents,
  SAMPLE_CAMPUSES,
  type SampleCampusKey,
} from "../_components/sample-students";
import { RankingsExplorer } from "./rankings-explorer";

export default async function DevRankingsPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ campus?: string }>;
}) {
  const { campus } = await searchParams;
  const initialScope: "mirai" | SampleCampusKey =
    SAMPLE_CAMPUSES.find((c) => c.key === campus)?.key ?? "mirai";
  const students = getSampleStudents();

  return (
    <main id="main-content" className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Student Performance Rankings</h1>
          <p className="text-sm text-text-muted">
            Compare students across all campuses (Mirai Rank) or filter by college and performance
            category.
          </p>
        </div>
        <Link href="/dev" className="text-sm text-accent-text underline">
          ← Back to Dev gallery
        </Link>
      </div>
      <DevSampleBanner>
        Development preview with dummy student data across Hi-Tech, Rathinam, and Jagannath
        University (not live).
      </DevSampleBanner>
      <RankingsExplorer students={students} initialScope={initialScope} />
    </main>
  );
}
