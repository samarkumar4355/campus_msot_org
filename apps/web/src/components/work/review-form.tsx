"use client";

import { useActionState } from "react";

import type { QueueControl } from "@campus-msot/core/verification";

import { Input, Select, Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { Tooltip } from "@/components/ui/tooltip";
import { reviewQueueFormAction, type ReviewFormState } from "@/lib/verification-actions";

const initialState: ReviewFormState = { status: "idle" };

export function ReviewForm({
  id,
  version,
  kind,
  zone,
  controls,
  rubric,
}: {
  id: string;
  version: number;
  kind: string;
  zone: "admin" | "hq";
  controls: readonly QueueControl[];
  rubric: string;
}) {
  const [state, action] = useActionState(reviewQueueFormAction, initialState);
  const submitted = state.status === "preview" || state.status === "error" ? state.values : {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="zone" value={zone} />
      <FormStatusMessage state={state.status === "preview" ? { status: "idle" } : state} />
      {state.status === "preview" ? (
        <div role="status" className="rounded-card border border-border p-3">
          <p className="font-medium">Readiness impact if verified</p>
          {state.impact.areaLabel &&
          state.impact.areaBefore !== null &&
          state.impact.areaAfter !== null ? (
            <p>
              {state.impact.areaLabel} {state.impact.areaBefore.toFixed(1)} →{" "}
              {state.impact.areaAfter.toFixed(1)} ({state.impact.areaDelta >= 0 ? "+" : ""}
              {state.impact.areaDelta.toFixed(1)})
            </p>
          ) : (
            <p>This item has no direct readiness area.</p>
          )}
          <p>
            Total {state.impact.totalBefore.toFixed(1)} → {state.impact.totalAfter.toFixed(1)} (
            {state.impact.totalDelta >= 0 ? "+" : ""}
            {state.impact.totalDelta.toFixed(1)})
            {state.impact.categoryBefore !== state.impact.categoryAfter
              ? ` · crosses into ${state.impact.categoryAfter}`
              : ` · remains ${state.impact.categoryAfter}`}
          </p>
        </div>
      ) : null}
      {controls.map((control) =>
        control.type === "checkbox" ? (
          <label key={control.name} className="flex items-center gap-2">
            <input
              type="checkbox"
              name={control.name}
              defaultChecked={submitted[control.name] === "on"}
            />
            {control.label}
          </label>
        ) : control.type === "rating" ? (
          <div key={control.name} className="space-y-2">
            <Input
              name={control.name}
              label={control.label}
              type="number"
              min={1}
              max={5}
              defaultValue={submitted[control.name]}
            />
            <Tooltip content={rubric}>
              <button type="button" className="text-sm underline">
                Rating rubric
              </button>
            </Tooltip>
            <details>
              <summary className="cursor-pointer text-sm">Read rubric</summary>
              <p className="whitespace-pre-wrap text-sm">{rubric}</p>
            </details>
          </div>
        ) : (
          <Select
            key={control.name}
            name={control.name}
            label={control.label}
            defaultValue={submitted[control.name] ?? control.initial}
            options={(control.options ?? []).map((value) => ({ value, label: value }))}
          />
        ),
      )}
      <Textarea
        defaultValue={submitted.studentReason ?? ""}
        name="studentReason"
        label="Student-visible reason"
        hint="Required when rejecting."
        maxLength={4000}
      />
      <Textarea
        defaultValue={submitted.privateNote ?? ""}
        name="privateNote"
        label="Private note"
        hint="Visible only to campus administrators and HQ."
        maxLength={4000}
      />
      <div className="flex flex-wrap gap-3">
        {kind !== "platform_stats" ? (
          <SubmitButton name="decision" value="preview" variant="secondary">
            Preview impact
          </SubmitButton>
        ) : null}
        <SubmitButton name="decision" value="verified">
          Verify
        </SubmitButton>
        <SubmitButton name="decision" value="rejected" variant="secondary">
          Reject
        </SubmitButton>
      </div>
    </form>
  );
}
