import { notFound } from "next/navigation";

import { DevSampleBanner } from "../../_components/dev-sample";
import { SHELL_SAMPLES } from "../samples";
import { ShellPreview } from "./shell-preview";

// Prerendered at build time, so in production every variant is a static 404 (the layout guard
// calls notFound()), and unknown names 404 without rendering.
export function generateStaticParams() {
  return SHELL_SAMPLES.map((s) => ({ shell: s.id }));
}
export const dynamicParams = false;

export default async function DevShellPage({ params }: PageProps<"/dev/shells/[shell]">) {
  const { shell } = await params;
  const sample = SHELL_SAMPLES.find((s) => s.id === shell);
  if (!sample) notFound();
  return (
    <ShellPreview shell={sample.id} pathname={`/dev/shells/${sample.id}`}>
      <div className="flex flex-col gap-4">
        <h1 className="text-3xl font-semibold">{sample.title}</h1>
        <DevSampleBanner />
      </div>
    </ShellPreview>
  );
}
