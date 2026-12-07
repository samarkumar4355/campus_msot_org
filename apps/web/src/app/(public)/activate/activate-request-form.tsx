"use client";

import { useActionState } from "react";

import { Input } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { requestActivationFormAction } from "@/lib/activation-actions";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";

export function ActivateRequestForm() {
  const [state, formAction] = useActionState(requestActivationFormAction, initialFormState);

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <FormStatusMessage state={state} fieldLabels={{ email: "Official email" }} />
      <Input
        id="email"
        name="email"
        type="email"
        label="Official email"
        autoComplete="email"
        required
        error={fieldError(state, "email")}
        defaultValue={submittedValue(state, "email")}
      />
      <SubmitButton className="w-full" loadingText="Sending link…">
        Send activation link
      </SubmitButton>
    </form>
  );
}
