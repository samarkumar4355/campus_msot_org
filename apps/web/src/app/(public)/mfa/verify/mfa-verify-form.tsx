"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { Input, RadioGroup } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { verifyMfaLoginAction } from "@/lib/auth-actions";
import { fieldError, initialFormState } from "@/lib/form-state";

export function MfaVerifyForm({ nextPath }: { nextPath: string }) {
  const [state, formAction] = useActionState(verifyMfaLoginAction, initialFormState);
  const [method, setMethod] = useState<"totp" | "backup">("totp");

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="next" value={nextPath} />
      <FormStatusMessage state={state} fieldLabels={{ code: "Verification code" }} />
      <RadioGroup
        name="method"
        label="Verification method"
        value={method}
        onValueChange={(value) => setMethod(value === "backup" ? "backup" : "totp")}
        options={[
          { value: "totp", label: "Authenticator code (6 digits)" },
          { value: "backup", label: "Recovery backup code" },
        ]}
      />
      <Input
        id="mfaVerifyCode"
        name="code"
        type="text"
        label={method === "backup" ? "Recovery backup code" : "6-digit authenticator code"}
        hint={
          method === "backup"
            ? "Enter one of the single-use backup codes saved during setup."
            : "Enter the 6-digit code shown in your authenticator app."
        }
        inputMode={method === "backup" ? "text" : "numeric"}
        autoComplete={method === "backup" ? "off" : "one-time-code"}
        maxLength={method === "backup" ? 32 : 8}
        required
        error={fieldError(state, "code")}
      />
      <SubmitButton className="w-full" loadingText="Verifying…">
        Verify and sign in
      </SubmitButton>
      <p className="text-sm text-text-muted">
        <Link href="/login" className="text-accent-text underline">
          Use a different account
        </Link>
      </p>
    </form>
  );
}
