"use client";

import { useActionState } from "react";

import { Input } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { setPasswordAction } from "@/lib/auth-actions";
import { fieldError, initialFormState } from "@/lib/form-state";

export function SetPasswordForm({ token }: { token: string }) {
  const [state, formAction] = useActionState(setPasswordAction, initialFormState);

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <FormStatusMessage
        state={state}
        fieldLabels={{
          newPassword: "New password",
          confirmPassword: "Confirm password",
        }}
      />
      <Input
        id="newPassword"
        name="newPassword"
        type="password"
        label="New password"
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
      <SubmitButton className="w-full" loadingText="Saving password…">
        Set password
      </SubmitButton>
    </form>
  );
}
