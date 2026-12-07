"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { Input, RadioGroup } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { reauthAction } from "@/lib/auth-actions";
import { fieldError, initialFormState } from "@/lib/form-state";

export function ReauthForm({ nextPath, hasTotp }: { nextPath: string; hasTotp: boolean }) {
  const [state, formAction] = useActionState(reauthAction, initialFormState);
  const [method, setMethod] = useState<"password" | "totp">("password");

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="next" value={nextPath} />
      <FormStatusMessage
        state={state}
        fieldLabels={{ password: "Password", code: "6-digit authenticator code" }}
      />
      {hasTotp ? (
        <RadioGroup
          name="method"
          label="Verification method"
          value={method}
          onValueChange={(value) => setMethod(value === "totp" ? "totp" : "password")}
          options={[
            { value: "password", label: "Account password" },
            { value: "totp", label: "Authenticator code (6 digits)" },
          ]}
        />
      ) : (
        <input type="hidden" name="method" value="password" />
      )}

      {method === "totp" && hasTotp ? (
        <Input
          id="reauthTotpCode"
          name="code"
          type="text"
          label="6-digit authenticator code"
          hint="Enter the current code from your authenticator app."
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={8}
          required
          error={fieldError(state, "code")}
        />
      ) : (
        <Input
          id="reauthPassword"
          name="password"
          type="password"
          label="Password"
          autoComplete="current-password"
          required
          error={fieldError(state, "password")}
        />
      )}

      <SubmitButton className="w-full" loadingText="Confirming identity…">
        Confirm identity
      </SubmitButton>
      <p className="text-sm text-text-muted">
        <Link href={nextPath} className="text-accent-text underline">
          Cancel and go back
        </Link>
      </p>
    </form>
  );
}
