"use client";

import { useActionState } from "react";

import type {
  HqBatchRow,
  HqProgramRow,
  HqSectionRow,
  HqSessionRow,
  SessionCurrentProposal,
} from "@campus-msot/core/dal";

import { Input, Select, Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { fieldError, initialFormState, submittedValue, type FormState } from "@/lib/form-state";
import {
  campusStatusFormAction,
  createBatchFormAction,
  createCampusFormAction,
  createSectionFormAction,
  createSessionFormAction,
  deleteSectionFormAction,
  renameSectionFormAction,
  setBatchYearFormAction,
  setCurrentSessionFormAction,
  updateBatchFormAction,
  updateCampusFormAction,
  updateSessionFormAction,
} from "@/lib/hq-campus-actions";

type FormAction = (prev: FormState, formData: FormData) => Promise<FormState>;

/** Field props with a per-form id prefix and the submitted value echoed back after an error. */
function field(state: FormState, prefix: string, name: string, initial?: string | number | null) {
  const echoed = submittedValue(state, name);
  return {
    id: `${prefix}${name}`,
    name,
    error: fieldError(state, name),
    defaultValue: echoed ?? (initial === null || initial === undefined ? "" : String(initial)),
  };
}

function useForm(action: FormAction) {
  return useActionState(action, initialFormState);
}

// ── Campus ──────────────────────────────────────────────────────────────────────────────────────

export interface CampusFormValues {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly displayLabel: string | null;
  readonly city: string | null;
  readonly state: string | null;
  readonly description: string | null;
  readonly status: "active" | "inactive" | "archived";
}

const CAMPUS_LABELS = {
  name: "Name",
  slug: "Slug",
  displayLabel: "Display label",
  city: "City",
  state: "State",
  description: "Description",
  status: "Status",
};

export function CampusForm({
  campus,
  slugLocked = false,
}: {
  campus?: CampusFormValues;
  /** The campus has students, so the slug can no longer change (plan.md §11.1). */
  slugLocked?: boolean;
}) {
  const [state, formAction] = useForm(campus ? updateCampusFormAction : createCampusFormAction);
  const prefix = campus ? "campus-edit-" : "campus-new-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <FormStatusMessage state={state} fieldLabels={CAMPUS_LABELS} idPrefix={prefix} />
      {campus ? <input type="hidden" name="campusId" value={campus.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Name"
          required
          maxLength={120}
          {...field(state, prefix, "name", campus?.name)}
        />
        <Input
          label="Slug"
          required
          maxLength={40}
          readOnly={slugLocked}
          hint={
            slugLocked
              ? "Fixed: this campus already has students."
              : "Used in links such as /campuses/pune. Lower-case letters, digits and hyphens."
          }
          {...field(state, prefix, "slug", campus?.slug)}
        />
        <Input
          label="Display label"
          hint="Optional. Shown instead of the name, e.g. “Mirai Pune”."
          maxLength={120}
          {...field(state, prefix, "displayLabel", campus?.displayLabel)}
        />
        <Select
          label="Status"
          required
          options={[
            { value: "active", label: "Active" },
            { value: "inactive", label: "Inactive" },
          ]}
          {...field(state, prefix, "status", campus?.status === "inactive" ? "inactive" : "active")}
        />
        <Input label="City" maxLength={80} {...field(state, prefix, "city", campus?.city)} />
        <Input label="State" maxLength={80} {...field(state, prefix, "state", campus?.state)} />
      </div>
      <Textarea
        label="Description"
        hint="Optional. Shown on the public campus page."
        rows={3}
        maxLength={2000}
        {...field(state, prefix, "description", campus?.description)}
      />
      <div>
        <SubmitButton loadingText="Saving…">
          {campus ? "Save campus" : "Create campus"}
        </SubmitButton>
      </div>
    </form>
  );
}

export function CampusStatusForm({
  campusId,
  intent,
  label,
  variant = "secondary",
}: {
  campusId: string;
  intent: "activate" | "deactivate" | "archive" | "restore";
  label: string;
  variant?: "secondary" | "danger" | "primary";
}) {
  const [state, formAction] = useForm(campusStatusFormAction);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <FormStatusMessage state={state} />
      <input type="hidden" name="campusId" value={campusId} />
      <input type="hidden" name="intent" value={intent} />
      <div>
        <SubmitButton variant={variant} size="sm" loadingText="Working…">
          {label}
        </SubmitButton>
      </div>
    </form>
  );
}

// ── Sessions ────────────────────────────────────────────────────────────────────────────────────

const SESSION_LABELS = { label: "Label", startsOn: "Starts on", endsOn: "Ends on" };

export function SessionForm({
  returnSlug,
  session,
}: {
  returnSlug: string;
  session?: HqSessionRow;
}) {
  const [state, formAction] = useForm(session ? updateSessionFormAction : createSessionFormAction);
  const prefix = session ? `session-${session.id}-` : "session-new-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <FormStatusMessage state={state} fieldLabels={SESSION_LABELS} idPrefix={prefix} />
      <input type="hidden" name="returnSlug" value={returnSlug} />
      {session ? <input type="hidden" name="sessionId" value={session.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          label="Label"
          required
          placeholder="2027-28"
          maxLength={7}
          {...field(state, prefix, "label", session?.label)}
        />
        <Input
          label="Starts on"
          type="date"
          required
          {...field(state, prefix, "startsOn", session?.startsOn)}
        />
        <Input
          label="Ends on"
          type="date"
          required
          {...field(state, prefix, "endsOn", session?.endsOn)}
        />
      </div>
      <div>
        <SubmitButton size="sm" loadingText="Saving…">
          {session ? "Save session" : "Add session"}
        </SubmitButton>
      </div>
    </form>
  );
}

/** Confirmation step for "mark current": HQ reviews and edits the proposed years first. */
export function SetCurrentSessionForm({
  proposal,
  returnSlug,
}: {
  proposal: SessionCurrentProposal;
  returnSlug: string;
}) {
  const [state, formAction] = useForm(setCurrentSessionFormAction);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <FormStatusMessage state={state} />
      <input type="hidden" name="sessionId" value={proposal.session.id} />
      <input type="hidden" name="returnSlug" value={returnSlug} />
      {proposal.rows.length === 0 ? (
        <p className="text-sm text-text-muted">
          No active batches to map. Marking the session current changes no year-of-study rows.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-card border border-border-subtle">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Proposed years of study for {proposal.session.label}
            </caption>
            <thead className="bg-surface-sunken text-left">
              <tr>
                <th scope="col" className="p-2">
                  Apply
                </th>
                <th scope="col" className="p-2">
                  Campus
                </th>
                <th scope="col" className="p-2">
                  Batch
                </th>
                <th scope="col" className="p-2">
                  Year in {proposal.previous ? proposal.previous.label : "current session"}
                </th>
                <th scope="col" className="p-2">
                  Year in {proposal.session.label}
                </th>
              </tr>
            </thead>
            <tbody>
              {proposal.rows.map((row) => {
                const yearId = `propose-year-${row.batchId}`;
                const errors = fieldError(state, `year:${row.batchId}`);
                return (
                  <tr key={row.batchId} className="border-t border-border-subtle">
                    <td className="p-2">
                      <input
                        type="checkbox"
                        name="include"
                        value={row.batchId}
                        defaultChecked={!row.outOfRange}
                        aria-label={`Apply to ${row.campusLabel} ${row.batchLabel}`}
                        className="size-4"
                      />
                    </td>
                    <td className="p-2">{row.campusLabel}</td>
                    <td className="p-2">
                      {row.batchLabel}
                      {row.outOfRange ? (
                        <span className="block text-xs text-warning-fg">
                          Beyond the batch length ({row.durationYears} years); not applied by
                          default.
                        </span>
                      ) : null}
                    </td>
                    <td className="p-2">{row.currentYear ?? "—"}</td>
                    <td className="p-2">
                      <label htmlFor={yearId} className="sr-only">
                        Year of study for {row.campusLabel} {row.batchLabel}
                      </label>
                      <input
                        id={yearId}
                        type="number"
                        name={`year:${row.batchId}`}
                        min={1}
                        max={6}
                        defaultValue={Math.min(Math.max(row.proposedYear, 1), 6)}
                        aria-invalid={errors ? true : undefined}
                        className="h-9 w-20 rounded-control border border-border-strong bg-surface-raised px-2"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div>
        <SubmitButton loadingText="Applying…">
          Confirm and make {proposal.session.label} current
        </SubmitButton>
      </div>
    </form>
  );
}

// ── Batches and year map ────────────────────────────────────────────────────────────────────────

const BATCH_LABELS = {
  startYear: "Start year",
  endYear: "End year",
  programId: "Program",
  label: "Label",
  status: "Status",
};

export function BatchForm({
  campusId,
  returnSlug,
  programs,
  batch,
}: {
  campusId: string;
  returnSlug: string;
  programs: readonly HqProgramRow[];
  batch?: HqBatchRow;
}) {
  const [state, formAction] = useForm(batch ? updateBatchFormAction : createBatchFormAction);
  const prefix = batch ? `batch-${batch.id}-` : "batch-new-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <FormStatusMessage state={state} fieldLabels={BATCH_LABELS} idPrefix={prefix} />
      <input type="hidden" name="returnSlug" value={returnSlug} />
      {batch ? (
        <input type="hidden" name="batchId" value={batch.id} />
      ) : (
        <input type="hidden" name="campusId" value={campusId} />
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          label="Start year"
          type="number"
          required
          min={2000}
          max={2100}
          {...field(state, prefix, "startYear", batch?.startYear)}
        />
        <Input
          label="End year"
          type="number"
          required
          min={2001}
          max={2106}
          {...field(state, prefix, "endYear", batch?.endYear)}
        />
        <Select
          label="Program"
          placeholder="No program"
          options={programs.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
          {...field(state, prefix, "programId", batch?.programId)}
        />
        <Input
          label="Label"
          hint="Optional. Defaults to “start–end”."
          maxLength={40}
          {...field(state, prefix, "label", batch?.label)}
        />
        <Select
          label="Status"
          required
          options={[
            { value: "active", label: "Active" },
            { value: "graduated", label: "Graduated (closed)" },
            { value: "archived", label: "Archived" },
          ]}
          {...field(state, prefix, "status", batch?.status ?? "active")}
        />
      </div>
      <div>
        <SubmitButton size="sm" loadingText="Saving…">
          {batch ? "Save batch" : "Add batch"}
        </SubmitButton>
      </div>
    </form>
  );
}

export function YearSetForm({
  returnSlug,
  batches,
  sessions,
}: {
  returnSlug: string;
  batches: readonly HqBatchRow[];
  sessions: readonly HqSessionRow[];
}) {
  const [state, formAction] = useForm(setBatchYearFormAction);
  const prefix = "year-set-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <FormStatusMessage
        state={state}
        fieldLabels={{ batchId: "Batch", sessionId: "Session", yearOfStudy: "Year of study" }}
        idPrefix={prefix}
      />
      <input type="hidden" name="returnSlug" value={returnSlug} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Select
          label="Batch"
          required
          placeholder="Choose a batch"
          options={batches.map((b) => ({ value: b.id, label: b.label }))}
          {...field(state, prefix, "batchId")}
        />
        <Select
          label="Session"
          required
          placeholder="Choose a session"
          options={sessions.map((s) => ({ value: s.id, label: s.label }))}
          {...field(state, prefix, "sessionId")}
        />
        <Input
          label="Year of study"
          type="number"
          min={1}
          max={6}
          hint="1–6. Leave empty to remove the mapping."
          {...field(state, prefix, "yearOfStudy")}
        />
      </div>
      <div>
        <SubmitButton size="sm" loadingText="Saving…">
          Save year of study
        </SubmitButton>
      </div>
    </form>
  );
}

// ── Sections ────────────────────────────────────────────────────────────────────────────────────

export function SectionCreateForm({
  campusId,
  returnSlug,
  batches,
}: {
  campusId: string;
  returnSlug: string;
  batches: readonly HqBatchRow[];
}) {
  const [state, formAction] = useForm(createSectionFormAction);
  const prefix = "section-new-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <FormStatusMessage
        state={state}
        fieldLabels={{ batchId: "Batch", code: "Section code" }}
        idPrefix={prefix}
      />
      <input type="hidden" name="campusId" value={campusId} />
      <input type="hidden" name="returnSlug" value={returnSlug} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Batch"
          required
          placeholder="Choose a batch"
          options={batches.map((b) => ({ value: b.id, label: b.label }))}
          {...field(state, prefix, "batchId")}
        />
        <Input
          label="Section code"
          required
          maxLength={16}
          placeholder="A"
          {...field(state, prefix, "code")}
        />
      </div>
      <div>
        <SubmitButton size="sm" loadingText="Saving…">
          Add section
        </SubmitButton>
      </div>
    </form>
  );
}

export function SectionRenameForm({
  section,
  returnSlug,
}: {
  section: HqSectionRow;
  returnSlug: string;
}) {
  const [state, formAction] = useForm(renameSectionFormAction);
  const prefix = `section-${section.id}-`;
  return (
    <form action={formAction} noValidate className="flex flex-wrap items-end gap-2">
      <FormStatusMessage state={state} fieldLabels={{ code: "Section code" }} idPrefix={prefix} />
      <input type="hidden" name="sectionId" value={section.id} />
      <input type="hidden" name="returnSlug" value={returnSlug} />
      <Input
        label={`New code for ${section.batchLabel} ${section.code}`}
        required
        maxLength={16}
        {...field(state, prefix, "code", section.code)}
      />
      <SubmitButton size="sm" variant="secondary" loadingText="Saving…">
        Rename
      </SubmitButton>
    </form>
  );
}

export function SectionDeleteForm({
  section,
  returnSlug,
}: {
  section: HqSectionRow;
  returnSlug: string;
}) {
  const [state, formAction] = useForm(deleteSectionFormAction);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <FormStatusMessage state={state} />
      <input type="hidden" name="sectionId" value={section.id} />
      <input type="hidden" name="returnSlug" value={returnSlug} />
      <div>
        <SubmitButton
          size="sm"
          variant="danger"
          loadingText="Deleting…"
          aria-label={`Delete section ${section.batchLabel} ${section.code}`}
        >
          Delete
        </SubmitButton>
      </div>
    </form>
  );
}
