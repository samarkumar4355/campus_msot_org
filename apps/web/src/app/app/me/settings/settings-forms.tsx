"use client";

import { useActionState } from "react";

import { Input } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { fieldError, initialFormState } from "@/lib/form-state";
import { changePasswordFormAction, revokeSessionFormAction } from "@/lib/settings-actions";

export function RevokeSessionForm({ sessionId, label }: { sessionId: string; label: string }) {
  const [state, formAction] = useActionState(revokeSessionFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col items-end gap-2">
      <input type="hidden" name="sessionId" value={sessionId} />
      <FormStatusMessage state={state} />
      <SubmitButton variant="secondary" size="sm" aria-label={`Sign out ${label}`}>
        Sign out
      </SubmitButton>
    </form>
  );
}

export function ChangePasswordForm() {
  const [state, formAction] = useActionState(changePasswordFormAction, initialFormState);
  return (
    <form action={formAction} noValidate className="flex max-w-md flex-col gap-4">
      <FormStatusMessage
        state={state}
        fieldLabels={{
          currentPassword: "Current password",
          newPassword: "New password",
          confirmPassword: "Confirm new password",
        }}
      />
      <Input
        id="currentPassword"
        name="currentPassword"
        type="password"
        label="Current password"
        autoComplete="current-password"
        required
        error={fieldError(state, "currentPassword")}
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
        label="Confirm new password"
        autoComplete="new-password"
        required
        error={fieldError(state, "confirmPassword")}
      />
      <SubmitButton loadingText="Changing password…">Change password</SubmitButton>
    </form>
  );
}
