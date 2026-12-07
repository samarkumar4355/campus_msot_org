"use client";

import { useActionState } from "react";

import type { RetryJobInput } from "@campus-msot/core/jobs";

import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { initialFormState } from "@/lib/form-state";
import { retryJobFormAction } from "@/lib/jobs-actions";

interface RetryFormProps {
  readonly jobId: string;
  readonly queue: RetryJobInput["queue"];
}

export function RetryForm({ jobId, queue }: RetryFormProps) {
  const [state, action] = useActionState(retryJobFormAction, initialFormState);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="queue" value={queue} />
      <input type="hidden" name="jobId" value={jobId} />
      <FormStatusMessage state={state} />
      <SubmitButton loadingText="Queuing…">Re-run</SubmitButton>
    </form>
  );
}
