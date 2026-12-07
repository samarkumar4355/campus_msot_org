"use client";

import { useActionState, useState } from "react";

import { Checkbox, Input, Select, Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { fieldError, initialFormState, submittedValue, type FormState } from "@/lib/form-state";
import {
  assignStudentAdminFormAction,
  changeAdminTitleFormAction,
  inviteStaffAdminFormAction,
  revokeAdminGrantFormAction,
} from "@/lib/hq-admin-actions";

export interface Option {
  readonly value: string;
  readonly label: string;
}

const STUDENT_TITLES: readonly Option[] = [
  { value: "president", label: "President" },
  { value: "vice_president", label: "Vice President" },
  { value: "other", label: "Other" },
];
const STAFF_TITLES: readonly Option[] = [
  { value: "campus_manager", label: "Campus Manager" },
  { value: "faculty_coordinator", label: "Faculty Coordinator" },
  { value: "other", label: "Other" },
];

function field(state: FormState, prefix: string, name: string, initial?: string | null) {
  return {
    id: `${prefix}${name}`,
    name,
    error: fieldError(state, name),
    defaultValue: submittedValue(state, name) ?? initial ?? "",
  };
}

export function AssignStudentForm({
  campusId,
  studentId,
  studentName,
}: {
  campusId: string;
  studentId: string;
  studentName: string;
}) {
  const [state, formAction] = useActionState(assignStudentAdminFormAction, initialFormState);
  const prefix = `assign-${studentId}-`;
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <FormStatusMessage state={state} />
      <input type="hidden" name="campusId" value={campusId} />
      <input type="hidden" name="studentId" value={studentId} />
      <div className="flex flex-wrap items-end gap-2">
        <Select
          label={`Title for ${studentName}`}
          options={STUDENT_TITLES}
          {...field(state, prefix, "title", "president")}
        />
        <SubmitButton size="sm" loadingText="Assigning…" aria-label={`Assign ${studentName}`}>
          Assign
        </SubmitButton>
      </div>
    </form>
  );
}

const INVITE_LABELS = {
  campusId: "Campus",
  name: "Name",
  email: "Email",
  title: "Title",
  exceptionReason: "Exception reason",
};

export function InviteStaffForm({
  campuses,
  defaultCampusId,
}: {
  campuses: readonly Option[];
  defaultCampusId: string | null;
}) {
  const [state, formAction] = useActionState(inviteStaffAdminFormAction, initialFormState);
  const [exception, setException] = useState(submittedValue(state, "domainException") === "on");
  const prefix = "invite-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <FormStatusMessage state={state} fieldLabels={INVITE_LABELS} idPrefix={prefix} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Campus"
          required
          placeholder="Choose a campus"
          options={campuses}
          {...field(state, prefix, "campusId", defaultCampusId)}
        />
        <Select
          label="Title"
          required
          options={STAFF_TITLES}
          {...field(state, prefix, "title", "campus_manager")}
        />
        <Input
          label="Name"
          required
          maxLength={200}
          autoComplete="off"
          {...field(state, prefix, "name")}
        />
        <Input
          label="Email"
          type="email"
          required
          autoComplete="off"
          hint="Must be on an allowed staff domain, unless you record an exception."
          {...field(state, prefix, "email")}
        />
      </div>
      <Checkbox
        id={`${prefix}domainException`}
        name="domainException"
        label="Allow an address outside the staff domains (exception, audited)"
        checked={exception}
        onChange={(event) => setException(event.target.checked)}
      />
      {exception ? (
        <Textarea
          label="Exception reason"
          required
          rows={2}
          maxLength={500}
          hint="At least 10 characters. Stored in the audit log."
          {...field(state, prefix, "exceptionReason")}
        />
      ) : null}
      <div>
        <SubmitButton loadingText="Sending invitation…">Send invitation</SubmitButton>
      </div>
    </form>
  );
}

export function TitleForm({
  grantId,
  current,
  kind,
  personName,
}: {
  grantId: string;
  current: string;
  kind: "student" | "staff";
  personName: string;
}) {
  const [state, formAction] = useActionState(changeAdminTitleFormAction, initialFormState);
  const prefix = `title-${grantId}-`;
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <FormStatusMessage state={state} />
      <input type="hidden" name="grantId" value={grantId} />
      <div className="flex flex-wrap items-end gap-2">
        <Select
          label={`Title for ${personName}`}
          options={kind === "student" ? STUDENT_TITLES : STAFF_TITLES}
          {...field(state, prefix, "title", current)}
        />
        <SubmitButton size="sm" variant="secondary" loadingText="Saving…">
          Change title
        </SubmitButton>
      </div>
    </form>
  );
}

export function RevokeForm({ grantId, personName }: { grantId: string; personName: string }) {
  const [state, formAction] = useActionState(revokeAdminGrantFormAction, initialFormState);
  const prefix = `revoke-${grantId}-`;
  return (
    <form action={formAction} noValidate className="flex flex-col gap-2">
      <FormStatusMessage state={state} fieldLabels={{ reason: "Reason" }} idPrefix={prefix} />
      <input type="hidden" name="grantId" value={grantId} />
      <Textarea
        label={`Reason for revoking ${personName}`}
        required
        rows={2}
        maxLength={500}
        {...field(state, prefix, "reason")}
      />
      <div>
        <SubmitButton size="sm" variant="danger" loadingText="Revoking…">
          Revoke grant
        </SubmitButton>
      </div>
    </form>
  );
}
