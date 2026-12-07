"use client";

import { useActionState } from "react";

import { Input } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";
import { acceptStaffInviteFormAction } from "@/lib/staff-invite-actions";

export function AcceptInviteForm({ token, defaultName }: { token: string; defaultName: string }) {
  const [state, formAction] = useActionState(acceptStaffInviteFormAction, initialFormState);

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <FormStatusMessage
        state={state}
        fieldLabels={{
          name: "Your name",
          newPassword: "Password",
          confirmPassword: "Confirm password",
        }}
      />
      <Input
        id="name"
        name="name"
        label="Your name"
        autoComplete="name"
        required
        maxLength={200}
        defaultValue={submittedValue(state, "name") ?? defaultName}
        error={fieldError(state, "name")}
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
      <SubmitButton className="w-full" loadingText="Accepting…">
        Accept and continue
      </SubmitButton>
    </form>
  );
}
