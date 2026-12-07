import Link from "next/link";

import { DevSampleBanner } from "../_components/dev-sample";
import { SHELL_SAMPLES } from "./samples";

export default function DevShellsIndex() {
  return (
    <main id="main-content" className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10">
      <h1 className="text-3xl font-semibold">Shells</h1>
      <DevSampleBanner>
        Each shell opens full-page with DEV SAMPLE content. Planned navigation entries show as inert
        text marked “(planned)” until their phase makes the route live.
      </DevSampleBanner>
      <ul className="flex flex-col gap-2">
        {SHELL_SAMPLES.map((s) => (
          <li key={s.id}>
            <Link href={`/dev/shells/${s.id}`} className="text-accent-text underline">
              {s.title}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
