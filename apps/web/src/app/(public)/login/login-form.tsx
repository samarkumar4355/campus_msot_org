"use client";

import Link from "next/link";
import { useActionState } from "react";

import { Input } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { loginAction } from "@/lib/auth-actions";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";

export function LoginForm({ nextPath }: { nextPath: string }) {
  const [state, formAction] = useActionState(loginAction, initialFormState);

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="next" value={nextPath} />
      <FormStatusMessage state={state} fieldLabels={{ email: "Email", password: "Password" }} />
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
      <Input
        id="password"
        name="password"
        type="password"
        label="Password"
        autoComplete="current-password"
        required
        error={fieldError(state, "password")}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link href="/forgot-password" className="text-accent-text underline">
          Forgot password?
        </Link>
        <Link href="/activate" className="text-accent-text underline">
          Activate student account
        </Link>
      </div>
      <SubmitButton className="w-full" loadingText="Signing in…">
        Sign in
      </SubmitButton>
    </form>
  );
}
