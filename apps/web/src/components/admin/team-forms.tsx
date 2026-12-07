"use client";

import { useActionState } from "react";

import { Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { fieldError, initialFormState, submittedValue, type FormState } from "@/lib/form-state";
import { handOverFormAction, removeAccessFormAction } from "@/lib/team-actions";

function field(state: FormState, prefix: string, name: string) {
  return {
    id: `${prefix}${name}`,
    name,
    error: fieldError(state, name),
    defaultValue: submittedValue(state, name) ?? "",
  };
}

/** Give the campus manager account to a student of this campus (they become President). */
export function HandOverForm({
  studentId,
  studentName,
}: {
  readonly studentId: string;
  readonly studentName: string;
}) {
  const [state, formAction] = useActionState(handOverFormAction, initialFormState);
  return (
    <form action={formAction} noValidate className="flex flex-col gap-2">
      <FormStatusMessage state={state} idPrefix={`handover-${studentId}-`} />
      <input type="hidden" name="studentId" value={studentId} />
      <div>
        <SubmitButton
          size="sm"
          loadingText="Giving access…"
          aria-label={`Give access to ${studentName}`}
        >
          Give access
        </SubmitButton>
      </div>
    </form>
  );
}

/** Remove a team member's campus manager access (never the last holder, never yourself). */
export function RemoveAccessForm({
  grantId,
  personName,
}: {
  readonly grantId: string;
  readonly personName: string;
}) {
  const [state, formAction] = useActionState(removeAccessFormAction, initialFormState);
  const prefix = `remove-${grantId}-`;
  return (
    <form action={formAction} noValidate className="flex flex-col gap-2">
      <FormStatusMessage state={state} fieldLabels={{ reason: "Reason" }} idPrefix={prefix} />
      <input type="hidden" name="grantId" value={grantId} />
      <Textarea
        label={`Reason for removing ${personName}`}
        required
        rows={2}
        maxLength={500}
        {...field(state, prefix, "reason")}
      />
      <div>
        <SubmitButton size="sm" variant="danger" loadingText="Removing…">
          Remove access
        </SubmitButton>
      </div>
    </form>
  );
}
