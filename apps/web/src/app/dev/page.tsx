import Link from "next/link";

import { DevSampleBanner } from "./_components/dev-sample";

export default function DevIndex() {
  return (
    <main id="main-content" className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10">
      <h1 className="text-3xl font-semibold">Dev gallery</h1>
      <DevSampleBanner />
      <ul className="flex flex-col gap-2">
        <li>
          <Link href="/dev/components" className="text-accent-text underline">
            Components
          </Link>
        </li>
        <li>
          <Link href="/dev/shells" className="text-accent-text underline">
            Shells
          </Link>
        </li>
        <li>
          <Link href="/dev/rankings" className="text-accent-text underline">
            Student rankings (Mirai Rank &amp; campus rankings with profile drill-down)
          </Link>
        </li>
        <li>
          <Link href="/dev/hackathons" className="text-accent-text underline">
            Indian student hackathons (Government, Private Companies, Major Tech / Orgs)
          </Link>
        </li>
        <li>
          <Link href="/dev/student-profile" className="text-accent-text underline">
            Student profile (dummy data preview)
          </Link>
        </li>
      </ul>
    </main>
  );
}
