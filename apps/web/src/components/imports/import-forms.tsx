"use client";

import { useActionState, useState } from "react";

import { Checkbox, Select } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { FieldErrors } from "@/components/ui/form-field";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";
import {
  confirmStudentImportFormAction,
  sendStudentImportActivationsFormAction,
  uploadStudentImportFormAction,
} from "@/lib/import-actions";

const MAX_BYTES = 2 * 1024 * 1024;

/** Upload a roster CSV. Type and size are checked here for fast feedback and again on the server. */
export function ImportUploadForm({
  zone,
  campuses,
  defaultCampusId,
}: {
  readonly zone: "admin" | "hq";
  readonly campuses: readonly { readonly id: string; readonly label: string }[];
  readonly defaultCampusId: string | null;
}) {
  const [state, formAction] = useActionState(uploadStudentImportFormAction, initialFormState);
  const [clientError, setClientError] = useState<string | null>(null);
  const fileErrors = clientError ? [clientError] : fieldError(state, "file");

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="zone" value={zone} />
      <FormStatusMessage
        state={state}
        fieldLabels={{ file: "CSV file", campusId: "Campus" }}
        idPrefix="import-"
      />
      {zone === "hq" ? (
        <Select
          id="import-campusId"
          name="campusId"
          label="Campus to import into"
          required
          placeholder="Choose a campus"
          options={campuses.map((c) => ({ value: c.id, label: c.label }))}
          defaultValue={submittedValue(state, "campusId") ?? defaultCampusId ?? ""}
          error={fieldError(state, "campusId")}
        />
      ) : null}
      <div className="flex flex-col gap-1">
        <label htmlFor="import-file" className="text-sm font-medium text-foreground">
          CSV file <span className="ml-1 text-text-muted">(required)</span>
        </label>
        <input
          id="import-file"
          name="file"
          type="file"
          accept=".csv,text/csv"
          required
          aria-describedby={fileErrors ? "import-file-hint import-file-error" : "import-file-hint"}
          aria-invalid={fileErrors ? true : undefined}
          className="block w-full max-w-full text-sm file:mr-3 file:rounded-control file:border file:border-border-subtle file:bg-card-bg file:px-3 file:py-1.5 file:text-sm"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (!file) return setClientError(null);
            if (!/\.csv$/i.test(file.name)) return setClientError("The file must end in .csv.");
            if (file.size > MAX_BYTES) return setClientError("Maximum size is 2 MB.");
            setClientError(null);
          }}
        />
        <p id="import-file-hint" className="text-sm text-text-muted">
          UTF-8 CSV, up to 2 MB and 5,000 rows. Nothing is saved to the roster until you confirm the
          preview.
        </p>
        <FieldErrors id={fileErrors ? "import-file-error" : undefined} errors={fileErrors ?? []} />
      </div>
      <div>
        <SubmitButton loadingText="Checking file…" disabled={clientError !== null}>
          Upload and preview
        </SubmitButton>
      </div>
    </form>
  );
}

/** Confirm a validated job. Activation emails are opt-in (off by default, plan.md §14.1.2). */
export function ImportConfirmForm({
  zone,
  jobId,
  createCount,
}: {
  readonly zone: "admin" | "hq";
  readonly jobId: string;
  readonly createCount: number;
}) {
  const [state, formAction] = useActionState(confirmStudentImportFormAction, initialFormState);
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <input type="hidden" name="zone" value={zone} />
      <input type="hidden" name="jobId" value={jobId} />
      <FormStatusMessage state={state} />
      {createCount > 0 ? (
        <Checkbox
          id="import-sendActivation"
          name="sendActivation"
          value="on"
          label="Send activation emails to new students"
          hint="Off by default. Up to 500 emails are sent now; you can send the rest from this page."
        />
      ) : null}
      <div>
        <SubmitButton loadingText="Applying import…">Confirm import</SubmitButton>
      </div>
    </form>
  );
}

export function ImportSendActivationsForm({
  zone,
  jobId,
  pending,
}: {
  readonly zone: "admin" | "hq";
  readonly jobId: string;
  readonly pending: number;
}) {
  const [state, formAction] = useActionState(
    sendStudentImportActivationsFormAction,
    initialFormState,
  );
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <input type="hidden" name="zone" value={zone} />
      <input type="hidden" name="jobId" value={jobId} />
      <FormStatusMessage state={state} />
      <div>
        <SubmitButton variant="secondary" loadingText="Sending…">
          {`Send activation emails (${Math.min(pending, 500)} of ${pending})`}
        </SubmitButton>
      </div>
    </form>
  );
}
