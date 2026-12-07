"use client";

import { Button } from "@/components/ui/button";

interface JobsErrorProps {
  readonly reset: () => void;
}

export default function JobsError({ reset }: JobsErrorProps) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3">
      <h1 className="text-xl font-semibold">Jobs could not be loaded</h1>
      <p>Check the database connection and migrations, then try again.</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
