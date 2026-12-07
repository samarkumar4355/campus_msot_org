"use client";
import { useActionState, useState } from "react";

import type { getAcademicOptions } from "@campus-msot/core/academics";

import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { uploadAcademicImportForm, confirmAcademicImportForm } from "@/lib/academic-import-actions";
import { initialFormState } from "@/lib/form-state";

interface Props {
  readonly options: Awaited<ReturnType<typeof getAcademicOptions>>;
}
export function AcademicImportForm({ options }: Props) {
  const [state, action] = useActionState(uploadAcademicImportForm, initialFormState);
  const [campusId, setCampusId] = useState(options.campuses[0]?.id ?? "");
  return (
    <form action={action} className="space-y-4">
      <FormStatusMessage state={state} />
      <div className="flex flex-wrap gap-4">
        <label>
          Campus
          <select
            name="campusId"
            required
            value={campusId}
            onChange={(e) => setCampusId(e.target.value)}
            className="block rounded border p-2"
          >
            {options.campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Batch
          <select key={campusId} name="batchId" required className="block rounded border p-2">
            {options.batches
              .filter((b) => b.campusId === campusId)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Session
          <select name="sessionId" required className="block rounded border p-2">
            {options.sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="break-words">Columns: roll_no, semester_no, sgpa (0 to 10, up to 2 decimals)</p>
      <p>
        UTF-8 CSV, maximum 2 MB and 5,000 rows. SGPA is the only mark Campus MSOT keeps. Every row
        must be valid before this import can be applied.
      </p>
      <label className="block">
        CSV file
        <input
          className="block max-w-full"
          type="file"
          name="file"
          accept=".csv,text/csv"
          required
        />
      </label>
      <SubmitButton loadingText="Checking file…">Upload and preview</SubmitButton>
    </form>
  );
}
export function AcademicImportConfirmForm({ jobId }: { readonly jobId: string }) {
  const [state, action] = useActionState(confirmAcademicImportForm, initialFormState);
  return (
    <form action={action}>
      <input type="hidden" name="jobId" value={jobId} />
      <FormStatusMessage state={state} />
      <SubmitButton loadingText="Applying import…">Confirm SGPA import</SubmitButton>
    </form>
  );
}
