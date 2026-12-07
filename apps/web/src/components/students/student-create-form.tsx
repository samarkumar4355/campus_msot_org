"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import type { BatchWithSectionsOption } from "@/lib/students-list";

import { buttonClasses } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { fieldError, initialFormState, submittedValue, type FormState } from "@/lib/form-state";
import { createStudentFormAction } from "@/lib/student-actions";

const FIELD_LABELS = {
  campusId: "Campus",
  rollNo: "Roll number",
  fullName: "Full name",
  officialEmail: "Official email",
  batchId: "Batch",
  sectionId: "Section",
  phone: "Phone",
  track: "Track",
};

function field(state: FormState, name: string, initial = "") {
  return {
    id: `create-${name}`,
    name,
    error: fieldError(state, name),
    defaultValue: submittedValue(state, name) ?? initial,
  };
}

export function StudentCreateForm({
  mode,
  campuses,
  defaultCampusId,
  batches,
  canEditPhone,
}: {
  readonly mode: "admin" | "hq";
  readonly campuses: readonly { readonly id: string; readonly label: string }[];
  readonly defaultCampusId: string | null;
  readonly batches: readonly BatchWithSectionsOption[];
  readonly canEditPhone: boolean;
}) {
  const [state, formAction] = useActionState(createStudentFormAction, initialFormState);
  const initialCampus =
    submittedValue(state, "campusId") ?? defaultCampusId ?? campuses[0]?.id ?? "";
  const [campusId, setCampusId] = useState(initialCampus);

  const visibleBatches =
    mode === "hq" ? batches.filter((b) => !campusId || b.campusId === campusId) : batches;

  const initialBatch = submittedValue(state, "batchId") ?? visibleBatches[0]?.id ?? "";
  const [batchId, setBatchId] = useState(initialBatch);

  const activeBatch = visibleBatches.find((b) => b.id === batchId) ?? visibleBatches[0] ?? null;
  const sections = activeBatch?.sections ?? [];

  const cancelHref = mode === "hq" ? "/hq/students" : "/admin/students";

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="zone" value={mode} />
      <FormStatusMessage state={state} fieldLabels={FIELD_LABELS} idPrefix="create-" />

      <div className="grid gap-4 sm:grid-cols-2">
        {mode === "hq" ? (
          <Select
            id="create-campusId"
            name="campusId"
            label="Campus"
            required
            placeholder="Choose a campus"
            options={campuses.map((c) => ({ value: c.id, label: c.label }))}
            value={campusId}
            error={fieldError(state, "campusId")}
            onChange={(e) => {
              const nextCampus = e.target.value;
              setCampusId(nextCampus);
              const firstBatch = batches.find((b) => b.campusId === nextCampus);
              setBatchId(firstBatch?.id ?? "");
            }}
          />
        ) : null}

        <Input
          label="Roll number"
          required
          maxLength={40}
          placeholder="e.g. MSOT-2026-001"
          hint="Trimmed and upper-cased automatically."
          {...field(state, "rollNo")}
        />
        <Input
          label="Full name"
          required
          maxLength={200}
          placeholder="e.g. Asha Mehta"
          {...field(state, "fullName")}
        />
        <Input
          label="Official email"
          type="email"
          required
          autoComplete="off"
          hint="Must be on an active allowed student domain."
          {...field(state, "officialEmail")}
        />

        <Select
          id="create-batchId"
          name="batchId"
          label="Batch"
          required
          placeholder="Choose a batch"
          options={visibleBatches.map((b) => ({ value: b.id, label: b.label }))}
          value={activeBatch?.id ?? ""}
          error={fieldError(state, "batchId")}
          onChange={(e) => setBatchId(e.target.value)}
        />

        <Select
          id="create-sectionId"
          name="sectionId"
          label="Section"
          placeholder={sections.length > 0 ? "Choose a section" : "No sections in this batch"}
          options={sections.map((s) => ({ value: s.id, label: `Section ${s.code}` }))}
          defaultValue={submittedValue(state, "sectionId") ?? sections[0]?.id ?? ""}
          error={fieldError(state, "sectionId")}
        />

        {canEditPhone ? (
          <Input
            label="Phone"
            type="tel"
            maxLength={32}
            placeholder="Optional, e.g. +919876543210"
            {...field(state, "phone")}
          />
        ) : null}

        <Input
          label="Track"
          maxLength={80}
          placeholder="Optional, e.g. Full-stack"
          {...field(state, "track")}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton loadingText="Adding student…">Add student</SubmitButton>
        <Link href={cancelHref} className={buttonClasses("secondary", "md")}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
