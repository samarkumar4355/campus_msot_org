"use client";

import { useActionState } from "react";

import { Input } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { forgotPasswordAction } from "@/lib/auth-actions";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";

export function ForgotPasswordForm() {
  const [state, formAction] = useActionState(forgotPasswordAction, initialFormState);

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <FormStatusMessage state={state} fieldLabels={{ email: "Email" }} />
      <Input
        id="email"
        name="email"
        type="email"
        label="Email"
        autoComplete="email"
        required
        error={fieldError(state, "email")}
        defaultValue={submittedValue(state, "email")}
      />
      <SubmitButton className="w-full" loadingText="Sending link…">
        Send reset link
      </SubmitButton>
    </form>
  );
}
