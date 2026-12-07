"use client";

import { useActionState, useMemo, useState } from "react";

import type { FieldAudienceCeiling } from "@campus-msot/core/authz";
import type { PrivacyFieldRow } from "@campus-msot/core/dal";

import { Input, Select } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { StatusChip } from "@/components/ui/status-chip";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";
import { updatePrivacySettingsFormAction } from "@/lib/hq-settings-actions";

const AUDIENCE_LABELS: Readonly<Record<FieldAudienceCeiling, string>> = {
  anonymous: "Public (anonymous)",
  members: "Members",
  campus_admin_student: "Campus admin (student)",
  campus_admin_staff: "Campus admin (staff)",
  super_admin: "Super Admin",
};

interface PrivacyEditorProps {
  readonly fields: readonly PrivacyFieldRow[];
}

export function PrivacyEditor({ fields }: PrivacyEditorProps) {
  const [state, formAction] = useActionState(updatePrivacySettingsFormAction, initialFormState);
  const [entityFilter, setEntityFilter] = useState("all");
  const [query, setQuery] = useState("");

  const entities = useMemo(() => {
    const unique = new Set(fields.map((f) => f.entity));
    return [...unique].sort();
  }, [fields]);

  const normalizedQuery = query.trim().toLowerCase();

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <FormStatusMessage state={state} />

      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          id="privacy-entity-filter"
          label="Filter by entity"
          value={entityFilter}
          onChange={(event) => setEntityFilter(event.target.value)}
          options={[
            { value: "all", label: `All entities (${entities.length})` },
            ...entities.map((entity) => ({ value: entity, label: entity })),
          ]}
        />
        <Input
          id="privacy-field-search"
          label="Search field key"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="e.g. resumeUrl, phone, bio"
        />
      </div>

      <div
        className="min-w-0 max-w-full overflow-x-auto rounded-card border border-border-subtle bg-card-bg"
        style={{ contain: "layout paint" }}
      >
        <table className="w-full text-left text-sm" data-testid="privacy-registry-table">
          <thead className="border-b border-border-subtle bg-surface-sunken text-xs uppercase text-text-muted">
            <tr>
              <th scope="col" className="px-3 py-2.5 font-medium">
                Entity
              </th>
              <th scope="col" className="px-3 py-2.5 font-medium">
                Key
              </th>
              <th scope="col" className="px-3 py-2.5 font-medium">
                Current audience
              </th>
              <th scope="col" className="px-3 py-2.5 font-medium">
                Hard maximum
              </th>
              <th scope="col" className="px-3 py-2.5 font-medium">
                Sensitive
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {fields.map((row) => {
              const hidden =
                (entityFilter !== "all" && row.entity !== entityFilter) ||
                (normalizedQuery.length > 0 &&
                  !row.fieldKey.toLowerCase().includes(normalizedQuery));
              const inputName = `field:${row.fieldKey}`;
              const error = fieldError(state, inputName);
              const selectedValue = submittedValue(state, inputName) ?? row.currentAudience;

              return (
                <tr key={row.fieldKey} hidden={hidden} data-testid={`privacy-row-${row.fieldKey}`}>
                  <td className="px-3 py-2.5 font-mono text-xs text-text-muted">{row.entity}</td>
                  <td className="px-3 py-2.5">
                    <span className="font-mono text-xs font-medium">{row.key}</span>
                    {row.studentOptInAudience ? (
                      <p className="mt-0.5 text-xs text-text-muted">
                        Student opt-in allowed up to {AUDIENCE_LABELS[row.studentOptInAudience]}
                      </p>
                    ) : null}
                    {!row.selfVisible ? (
                      <p className="mt-0.5 text-xs text-text-muted">Hidden from self</p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5">
                    {row.editable ? (
                      <Select
                        id={`select-${row.fieldKey}`}
                        name={inputName}
                        label={<span className="sr-only">{`Audience for ${row.fieldKey}`}</span>}
                        defaultValue={selectedValue}
                        error={error}
                        options={row.allowedOptions.map((aud) => ({
                          value: aud,
                          label: AUDIENCE_LABELS[aud],
                        }))}
                      />
                    ) : (
                      <span className="text-xs text-text-muted">
                        {AUDIENCE_LABELS[row.currentAudience]} · fixed
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusChip
                      tone={row.maxAudience === "anonymous" ? "info" : "neutral"}
                      size="sm"
                    >
                      {AUDIENCE_LABELS[row.maxAudience]}
                    </StatusChip>
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusChip tone={row.sensitive ? "warning" : "neutral"} size="sm">
                      {row.sensitive ? "Yes" : "No"}
                    </StatusChip>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-end gap-3">
        <SubmitButton loadingText="Saving…">Save field privacy</SubmitButton>
      </div>
    </form>
  );
}
