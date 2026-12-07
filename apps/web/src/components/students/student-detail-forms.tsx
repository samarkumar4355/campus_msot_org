"use client";

import { useActionState, useState } from "react";

import type { BatchWithSectionsOption } from "@/lib/students-list";
import type { AdminTitle } from "@campus-msot/core/authz";
import type { StudentDetailView, TransferTargetCampusOption } from "@campus-msot/core/dal";

import { Checkbox, Input, Select, Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { fieldError, initialFormState, submittedValue, type FormState } from "@/lib/form-state";
import {
  deactivateStudentFormAction,
  reactivateStudentFormAction,
  resendStudentActivationFormAction,
  transferStudentFormAction,
  updateStudentFormAction,
} from "@/lib/student-actions";

function field(state: FormState, prefix: string, name: string, initial?: string | null) {
  return {
    id: `${prefix}${name}`,
    name,
    error: fieldError(state, name),
    defaultValue: submittedValue(state, name) ?? initial ?? "",
  };
}

export function EditStudentForm({
  mode,
  detail,
  batches,
  canEditPhone,
}: {
  readonly mode: "admin" | "hq";
  readonly detail: StudentDetailView;
  readonly batches: readonly BatchWithSectionsOption[];
  readonly canEditPhone: boolean;
}) {
  const [state, formAction] = useActionState(updateStudentFormAction, initialFormState);
  const initialBatchId = submittedValue(state, "batchId") ?? detail.batchId ?? batches[0]?.id ?? "";
  const [batchId, setBatchId] = useState(initialBatchId);
  const activeBatch = batches.find((b) => b.id === batchId) ?? batches[0] ?? null;
  const sections = activeBatch?.sections ?? [];
  const prefix = "edit-";

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="zone" value={mode} />
      <input type="hidden" name="studentId" value={detail.student.id} />
      <FormStatusMessage
        state={state}
        fieldLabels={{
          rollNo: "Roll number",
          fullName: "Full name",
          officialEmail: "Official email",
          batchId: "Batch",
          sectionId: "Section",
          phone: "Phone",
          track: "Track",
        }}
        idPrefix={prefix}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Roll number"
          required
          maxLength={40}
          {...field(state, prefix, "rollNo", detail.student.rollNo)}
        />
        <Input
          label="Full name"
          required
          maxLength={200}
          {...field(state, prefix, "fullName", detail.student.fullName)}
        />
        <Input
          label="Official email"
          type="email"
          required
          {...field(state, prefix, "officialEmail", detail.student.officialEmail)}
        />

        <Select
          id={`${prefix}batchId`}
          name="batchId"
          label="Batch"
          required
          options={batches.map((b) => ({ value: b.id, label: b.label }))}
          value={activeBatch?.id ?? ""}
          error={fieldError(state, "batchId")}
          onChange={(e) => setBatchId(e.target.value)}
        />

        <Select
          id={`${prefix}sectionId`}
          name="sectionId"
          label="Section"
          placeholder={sections.length > 0 ? "No section" : "No sections in batch"}
          options={sections.map((s) => ({ value: s.id, label: `Section ${s.code}` }))}
          defaultValue={submittedValue(state, "sectionId") ?? detail.sectionId ?? ""}
          error={fieldError(state, "sectionId")}
        />

        {canEditPhone ? (
          <Input
            label="Phone"
            type="tel"
            maxLength={32}
            {...field(state, prefix, "phone", detail.student.phone ?? "")}
          />
        ) : null}

        <Input
          label="Track"
          maxLength={80}
          {...field(state, prefix, "track", detail.profile.track ?? "")}
        />
      </div>

      <div>
        <SubmitButton loadingText="Saving…">Save changes</SubmitButton>
      </div>
    </form>
  );
}

export function ResendActivationForm({
  mode,
  studentId,
}: {
  readonly mode: "admin" | "hq";
  readonly studentId: string;
}) {
  const [state, formAction] = useActionState(resendStudentActivationFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="zone" value={mode} />
      <input type="hidden" name="studentId" value={studentId} />
      <FormStatusMessage state={state} idPrefix="resend-" />
      <div>
        <SubmitButton variant="secondary" loadingText="Sending link…">
          Resend activation email
        </SubmitButton>
      </div>
    </form>
  );
}

const ADMIN_TITLE_LABELS: Readonly<Record<AdminTitle, string>> = {
  campus_manager: "Campus Manager",
  faculty_coordinator: "Faculty Coordinator",
  president: "President",
  vice_president: "Vice President",
  other: "Other",
};

export function DeactivateStudentForm({
  mode,
  studentId,
  activeGrantTitle,
  isSelf,
}: {
  readonly mode: "admin" | "hq";
  readonly studentId: string;
  readonly activeGrantTitle: AdminTitle | null;
  readonly isSelf: boolean;
}) {
  const [state, formAction] = useActionState(deactivateStudentFormAction, initialFormState);
  const [revokeGrant, setRevokeGrant] = useState(
    submittedValue(state, "revokeAdminGrant") === "on" || mode === "hq",
  );
  const prefix = "deact-";

  if (isSelf) {
    return (
      <p className="text-sm text-text-muted">
        You cannot deactivate your own student record. Another administrator must do this.
      </p>
    );
  }

  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <input type="hidden" name="zone" value={mode} />
      <input type="hidden" name="studentId" value={studentId} />
      <FormStatusMessage state={state} fieldLabels={{ reason: "Reason" }} idPrefix={prefix} />

      {activeGrantTitle ? (
        <Notice tone="warning">
          <p className="font-semibold">Student holds an active Campus Admin grant</p>
          {mode === "hq" ? (
            <p>
              This student is currently assigned as{" "}
              <strong>{ADMIN_TITLE_LABELS[activeGrantTitle]}</strong>. Deactivating disables their
              account and ends all sessions immediately; confirm below to revoke their admin grant.
            </p>
          ) : (
            <p>
              This student is currently assigned as{" "}
              <strong>{ADMIN_TITLE_LABELS[activeGrantTitle]}</strong>. Deactivating suspends their
              sessions and sign-in immediately and flags Mirai HQ to revoke the admin grant.
            </p>
          )}
        </Notice>
      ) : null}

      <Textarea
        label="Reason for deactivating"
        required
        rows={2}
        maxLength={500}
        hint="Required. Recorded in the audit log."
        {...field(state, prefix, "reason")}
      />

      {mode === "hq" && activeGrantTitle ? (
        <Checkbox
          id={`${prefix}revokeAdminGrant`}
          name="revokeAdminGrant"
          label={`Revoke active Campus Admin grant (${ADMIN_TITLE_LABELS[activeGrantTitle]})`}
          checked={revokeGrant}
          onChange={(e) => setRevokeGrant(e.target.checked)}
        />
      ) : null}

      <div>
        <SubmitButton variant="danger" loadingText="Deactivating…">
          Deactivate student
        </SubmitButton>
      </div>
    </form>
  );
}

export function ReactivateStudentForm({
  mode,
  studentId,
}: {
  readonly mode: "admin" | "hq";
  readonly studentId: string;
}) {
  const [state, formAction] = useActionState(reactivateStudentFormAction, initialFormState);
  const prefix = "react-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <input type="hidden" name="zone" value={mode} />
      <input type="hidden" name="studentId" value={studentId} />
      <FormStatusMessage state={state} fieldLabels={{ reason: "Reason" }} idPrefix={prefix} />
      <Textarea
        label="Reason for reactivating"
        required
        rows={2}
        maxLength={500}
        hint="Required. Recorded in the audit log."
        {...field(state, prefix, "reason")}
      />
      <div>
        <SubmitButton variant="primary" loadingText="Reactivating…">
          Reactivate student
        </SubmitButton>
      </div>
    </form>
  );
}

export function TransferStudentForm({
  studentId,
  currentRollNo,
  targets,
  activeGrantTitle,
}: {
  readonly studentId: string;
  readonly currentRollNo: string;
  readonly targets: readonly TransferTargetCampusOption[];
  readonly activeGrantTitle: AdminTitle | null;
}) {
  const [state, formAction] = useActionState(transferStudentFormAction, initialFormState);
  const initialCampus = submittedValue(state, "targetCampusId") ?? targets[0]?.id ?? "";
  const [campusId, setCampusId] = useState(initialCampus);
  const selectedCampus = targets.find((c) => c.id === campusId) ?? targets[0] ?? null;

  const targetBatches = selectedCampus?.batches ?? [];
  const initialBatch = submittedValue(state, "targetBatchId") ?? targetBatches[0]?.id ?? "";
  const [batchId, setBatchId] = useState(initialBatch);
  const selectedBatch = targetBatches.find((b) => b.id === batchId) ?? targetBatches[0] ?? null;
  const targetSections = selectedBatch?.sections ?? [];

  const [confirmRevoke, setConfirmRevoke] = useState(
    submittedValue(state, "confirmRevokeGrant") === "on",
  );
  const prefix = "transfer-";

  if (targets.length === 0) {
    return (
      <p className="text-sm text-text-muted">
        No other active campuses with batches are available as transfer targets.
      </p>
    );
  }

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="studentId" value={studentId} />
      <FormStatusMessage
        state={state}
        fieldLabels={{
          targetCampusId: "Target campus",
          targetBatchId: "Target batch",
          targetSectionId: "Target section",
          rollNo: "Roll number",
          reason: "Reason",
          confirmRevokeGrant: "Grant revocation confirmation",
        }}
        idPrefix={prefix}
      />

      {activeGrantTitle ? (
        <Notice tone="warning">
          <p className="font-semibold">Active old-campus admin grant</p>
          <p>
            This student holds a <strong>{ADMIN_TITLE_LABELS[activeGrantTitle]}</strong> grant on
            their current campus. Confirm revoking it below to complete the transfer.
          </p>
        </Notice>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          id={`${prefix}targetCampusId`}
          name="targetCampusId"
          label="Target campus"
          required
          options={targets.map((c) => ({ value: c.id, label: c.label }))}
          value={selectedCampus?.id ?? ""}
          error={fieldError(state, "targetCampusId")}
          onChange={(e) => {
            const nextCampusId = e.target.value;
            setCampusId(nextCampusId);
            const nextCampus = targets.find((c) => c.id === nextCampusId);
            setBatchId(nextCampus?.batches[0]?.id ?? "");
          }}
        />
        <Select
          id={`${prefix}targetBatchId`}
          name="targetBatchId"
          label="Target batch"
          required
          placeholder={
            targetBatches.length > 0 ? "Choose a batch" : "Target campus has no active batches"
          }
          options={targetBatches.map((b) => ({ value: b.id, label: b.label }))}
          value={selectedBatch?.id ?? ""}
          error={fieldError(state, "targetBatchId")}
          onChange={(e) => setBatchId(e.target.value)}
        />
        <Select
          id={`${prefix}targetSectionId`}
          name="targetSectionId"
          label="Target section"
          placeholder={targetSections.length > 0 ? "No section" : "No sections in target batch"}
          options={targetSections.map((s) => ({ value: s.id, label: `Section ${s.code}` }))}
          defaultValue={submittedValue(state, "targetSectionId") ?? targetSections[0]?.id ?? ""}
          error={fieldError(state, "targetSectionId")}
        />
        <Input
          label="Roll number at target campus"
          maxLength={40}
          hint={`Leave blank to keep ${currentRollNo}.`}
          {...field(state, prefix, "rollNo", "")}
        />
      </div>

      <Textarea
        label="Reason for transfer"
        required
        rows={2}
        maxLength={500}
        hint="Required. Ends the current enrolment and starts a new enrolment at the target campus."
        {...field(state, prefix, "reason")}
      />

      {activeGrantTitle ? (
        <Checkbox
          id={`${prefix}confirmRevokeGrant`}
          name="confirmRevokeGrant"
          label={`Confirm revoking old-campus ${ADMIN_TITLE_LABELS[activeGrantTitle]} grant`}
          checked={confirmRevoke}
          error={fieldError(state, "confirmRevokeGrant")}
          onChange={(e) => setConfirmRevoke(e.target.checked)}
        />
      ) : null}

      <div>
        <SubmitButton variant="secondary" loadingText="Transferring…">
          Transfer student
        </SubmitButton>
      </div>
    </form>
  );
}
