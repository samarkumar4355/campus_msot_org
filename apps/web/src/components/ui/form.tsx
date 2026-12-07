"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";

import { Button, type ButtonProps } from "./button";
import { AlertTriangleIcon, CheckCircleIcon } from "./icons";

import type { FormState } from "@/lib/form-state";

/**
 * Server-action form pattern:
 *
 *   const [state, formAction] = useActionState(saveProfile, initialFormState);
 *   <form action={formAction} noValidate>
 *     <FormStatusMessage state={state} fieldLabels={{ email: "Email" }} />
 *     <Input name="email" label="Email" error={fieldError(state, "email")}
 *            defaultValue={submittedValue(state, "email")} />
 *     <SubmitButton>Save</SubmitButton>
 *   </form>
 *
 * The action validates with `parseForm(schema, formData)` on the server and returns FormState.
 */

/**
 * Error summary or success message. On a new error it receives focus and is announced
 * (role="alert"); each field error links to its field by id.
 */
export function FormStatusMessage({
  state,
  fieldLabels = {},
  idPrefix = "",
}: {
  state: FormState;
  /** Field name → visible label, for the summary links. Unlisted fields are summarised by message. */
  fieldLabels?: Record<string, string>;
  /** Prefix used for field ids, if fields were given explicit ids (`${idPrefix}${name}`). */
  idPrefix?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status === "error") ref.current?.focus();
  }, [state]);

  if (state.status === "idle") return null;

  if (state.status === "success") {
    return (
      <div
        role="status"
        className="flex items-start gap-2 rounded-control border border-success-border bg-success-bg p-3 text-sm text-success-fg"
      >
        <CheckCircleIcon className="mt-0.5" />
        <p>{state.message}</p>
      </div>
    );
  }

  const entries = Object.entries(state.fieldErrors);
  return (
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      className="flex flex-col gap-2 rounded-control border border-danger-border bg-danger-bg p-3 text-sm text-danger-fg"
    >
      <p className="flex items-start gap-2 font-medium">
        <AlertTriangleIcon className="mt-0.5" />
        {state.message}
      </p>
      {entries.length > 0 ? (
        <ul className="ml-6 list-disc">
          {entries.map(([name, messages]) =>
            messages.map((message) => (
              <li key={`${name}:${message}`}>
                {name !== "_form" && fieldLabels[name] ? (
                  <a href={`#${idPrefix}${name}`} className="underline">
                    {fieldLabels[name]}: {message}
                  </a>
                ) : (
                  message
                )}
              </li>
            )),
          )}
        </ul>
      ) : null}
    </div>
  );
}

/** Submit button that shows the loading state while its form's action is pending. */
export function SubmitButton({ children, ...props }: Omit<ButtonProps, "type" | "loading">) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" loading={pending} {...props}>
      {children}
    </Button>
  );
}
