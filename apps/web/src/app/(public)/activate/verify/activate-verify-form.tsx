"use client";

import { useActionState } from "react";

import { Input } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { verifyActivationFormAction } from "@/lib/activation-actions";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";

export function ActivateVerifyForm({ token }: { token: string }) {
  const [state, formAction] = useActionState(verifyActivationFormAction, initialFormState);

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <FormStatusMessage
        state={state}
        fieldLabels={{
          rollNo: "Roll number",
          newPassword: "Password",
          confirmPassword: "Confirm password",
        }}
      />
      <Input
        id="rollNo"
        name="rollNo"
        type="text"
        label="Roll number"
        autoComplete="off"
        required
        error={fieldError(state, "rollNo")}
        defaultValue={submittedValue(state, "rollNo")}
      />
      <Input
        id="newPassword"
        name="newPassword"
        type="password"
        label="Password"
        hint="At least 10 characters."
        autoComplete="new-password"
        required
        error={fieldError(state, "newPassword")}
      />
      <Input
        id="confirmPassword"
        name="confirmPassword"
        type="password"
        label="Confirm password"
        autoComplete="new-password"
        required
        error={fieldError(state, "confirmPassword")}
      />
      <SubmitButton className="w-full" loadingText="Activating account…">
        Activate account
      </SubmitButton>
    </form>
  );
}
