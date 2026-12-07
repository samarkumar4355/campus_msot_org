"use client";
import { useActionState } from "react";

import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { initialFormState } from "@/lib/form-state";
import { markNotificationReadFormAction } from "@/lib/notification-actions";

export function NotificationRead({ id }: { id: string }) {
  const [state, action] = useActionState(markNotificationReadFormAction, initialFormState);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <FormStatusMessage state={state} />
      <SubmitButton variant="secondary" size="sm">
        Mark as read
      </SubmitButton>
    </form>
  );
}
