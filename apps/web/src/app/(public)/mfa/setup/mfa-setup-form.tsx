"use client";

import { useActionState } from "react";

import { Input } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { enableTotpAction, verifyTotpSetupAction, type EnableTotpState } from "@/lib/auth-actions";
import { fieldError, initialFormState } from "@/lib/form-state";

const initialEnableState: EnableTotpState = { status: "idle" };

export function MfaSetupForm() {
  const [enableState, enableFormAction] = useActionState(enableTotpAction, initialEnableState);
  const [verifyState, verifyFormAction] = useActionState(verifyTotpSetupAction, initialFormState);

  if (enableState.status !== "ready") {
    const startFormState =
      enableState.status === "error"
        ? {
            status: "error" as const,
            message: enableState.message,
            fieldErrors: enableState.fieldErrors,
            values: enableState.values,
          }
        : initialFormState;

    return (
      <form action={enableFormAction} noValidate className="flex flex-col gap-4">
        <FormStatusMessage state={startFormState} fieldLabels={{ password: "Current password" }} />
        <Input
          id="currentPasswordForMfa"
          name="password"
          type="password"
          label="Current password"
          hint="Confirm your password to generate a new authenticator setup key."
          autoComplete="current-password"
          required
          error={fieldError(startFormState, "password")}
        />
        <SubmitButton className="w-full" loadingText="Generating setup key…">
          Continue to authenticator setup
        </SubmitButton>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-center gap-3 rounded-card border border-border-subtle bg-surface-sunken p-4">
        <svg
          viewBox={`0 0 ${enableState.qrSize} ${enableState.qrSize}`}
          width={200}
          height={200}
          role="img"
          aria-label="Authenticator setup QR code"
          shapeRendering="crispEdges"
          className="rounded-control border border-border-subtle bg-white p-2 text-black"
        >
          <g transform="translate(1 1)">
            <path d={enableState.qrPath} fill="currentColor" />
          </g>
        </svg>
        <div className="flex w-full flex-col gap-1 text-center">
          <span className="text-xs font-medium tracking-wide text-text-muted uppercase">
            Manual setup key
          </span>
          <code
            data-testid="totp-manual-secret"
            className="rounded-control bg-surface-raised px-2 py-1 font-mono text-sm break-all text-foreground"
          >
            {enableState.manualSecret}
          </code>
        </div>
      </div>

      {enableState.backupCodes.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-control border border-border-subtle bg-surface-sunken p-3">
          <p className="text-sm font-medium text-foreground">Recovery backup codes</p>
          <p className="text-xs text-text-muted">
            Store these single-use recovery codes safely in case you lose access to your
            authenticator device.
          </p>
          <ul
            data-testid="mfa-backup-codes"
            className="grid grid-cols-2 gap-1.5 font-mono text-xs text-foreground"
          >
            {enableState.backupCodes.map((code) => (
              <li key={code} className="rounded-control bg-surface-raised px-2 py-1 text-center">
                {code}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <form action={verifyFormAction} noValidate className="flex flex-col gap-4">
        <FormStatusMessage
          state={verifyState}
          fieldLabels={{ code: "6-digit authenticator code" }}
        />
        <Input
          id="totpCode"
          name="code"
          type="text"
          label="6-digit authenticator code"
          hint="Scan the QR code or enter the setup key in your authenticator app, then enter the 6-digit code."
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={8}
          required
          error={fieldError(verifyState, "code")}
        />
        <SubmitButton className="w-full" loadingText="Verifying code…">
          Verify and activate authenticator
        </SubmitButton>
      </form>
    </div>
  );
}
