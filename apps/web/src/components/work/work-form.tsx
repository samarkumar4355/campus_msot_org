"use client";

import { useActionState } from "react";

import { Checkbox, Input, Select, Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { initialFormState, fieldError, submittedValue } from "@/lib/form-state";
import { saveWorkFormAction } from "@/lib/work-actions";
import { WORK_FIELDS, type WorkKind } from "@/lib/work-fields";

interface WorkFormProps {
  readonly kind: WorkKind;
  readonly mode: "new" | "draft" | "edit" | "correction";
  readonly id?: string;
  readonly version?: number;
  readonly values?: Readonly<Record<string, string>>;
  readonly projects: readonly { id: string; title: string }[];
}
export function WorkForm({ kind, mode, id, version, values = {}, projects }: WorkFormProps) {
  const [state, action] = useActionState(saveWorkFormAction, initialFormState);
  const fields = [{ name: "title", label: "Title" }, ...WORK_FIELDS[kind]];
  const text = (name: string) => submittedValue(state, name) ?? values[name] ?? "";
  return (
    <form
      action={action}
      noValidate
      className="flex min-w-0 flex-col gap-5 rounded-card border border-border-subtle bg-card-bg p-5"
    >
      <FormStatusMessage
        state={state}
        fieldLabels={Object.fromEntries(fields.map((f) => [f.name, f.label]))}
        idPrefix="work-"
      />
      <input type="hidden" name="kind" value={kind} />
      {id ? <input type="hidden" name="id" value={id} /> : null}
      {version !== undefined ? <input type="hidden" name="version" value={version} /> : null}
      <p className="text-sm text-text-muted">
        Use https:// links for proof. Files cannot be uploaded. Drafts must include the required
        fields.
      </p>
      <div
        key={JSON.stringify(state.status === "error" ? state.values : values)}
        className="grid min-w-0 gap-4 sm:grid-cols-2 [&>div]:min-w-0"
      >
        {fields.map((field) => {
          const props = {
            id: `work-${field.name}`,
            name: field.name,
            label: field.label,
            required: !field.optional,
            error: fieldError(state, field.name),
            hint: field.hint,
            defaultValue: text(field.name),
          };
          if (field.type === "checkbox")
            return (
              <Checkbox
                key={field.name}
                {...props}
                defaultValue={undefined}
                value="true"
                defaultChecked={text(field.name) === "true"}
              />
            );
          if (field.options || field.type === "project")
            return (
              <Select
                key={field.name}
                {...props}
                placeholder={field.optional ? "None" : "Choose an option"}
                options={
                  field.options?.map((v) => ({ value: v, label: v.replaceAll("_", " ") })) ??
                  projects.map((p) => ({ value: p.id, label: p.title }))
                }
              />
            );
          if (field.type === "textarea" || field.type === "team")
            return (
              <Textarea
                key={field.name}
                {...props}
                maxLength={field.maxLength}
                className="sm:col-span-2"
              />
            );
          return (
            <Input
              key={field.name}
              {...props}
              type={field.type === "tags" ? "text" : (field.type ?? "text")}
              maxLength={field.type === "url" ? 2048 : field.maxLength}
              step={field.type === "number" ? 1 : undefined}
            />
          );
        })}
      </div>
      <div className="flex flex-wrap gap-3">
        {mode === "new" ? (
          <>
            <SubmitButton name="intent" value="create_submit">
              Submit for review
            </SubmitButton>
            <SubmitButton variant="secondary" name="intent" value="create">
              Save draft
            </SubmitButton>
          </>
        ) : (
          <SubmitButton name="intent" value={mode === "correction" ? "correction" : "edit"}>
            {mode === "correction"
              ? "Submit correction"
              : mode === "draft"
                ? "Save draft"
                : "Save and resubmit"}
          </SubmitButton>
        )}
      </div>
    </form>
  );
}
