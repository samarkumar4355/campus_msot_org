"use client";

import { useActionState, useState } from "react";

import type { WorkStatus } from "@campus-msot/core/work";

import { Button } from "@/components/ui/button";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { initialFormState } from "@/lib/form-state";
import { saveWorkFormAction } from "@/lib/work-actions";

export function WorkControls({
  id,
  version,
  status,
}: {
  id: string;
  version: number;
  status: WorkStatus;
}) {
  const [state, action] = useActionState(saveWorkFormAction, initialFormState);
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (status === "verified") return null;
  return (
    <form action={action} className="flex flex-col gap-3">
      <FormStatusMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={version} />
      <div className="flex flex-wrap gap-3">
        {status === "draft" ? (
          <SubmitButton name="intent" value="submit">
            Submit for review
          </SubmitButton>
        ) : null}
        {status === "pending" ? (
          <SubmitButton name="intent" value="withdraw" variant="secondary">
            Withdraw
          </SubmitButton>
        ) : null}
        <Button type="button" variant="danger" onClick={() => setConfirmDelete(!confirmDelete)}>
          {confirmDelete ? "Cancel delete" : "Delete"}
        </Button>
      </div>
      {confirmDelete ? (
        <div className="flex flex-col gap-2 rounded-card border border-danger-border p-4">
          <p>Delete this submission? It will be removed from My Work.</p>
          <SubmitButton variant="danger" name="intent" value="delete">
            Confirm delete
          </SubmitButton>
        </div>
      ) : null}
    </form>
  );
}
