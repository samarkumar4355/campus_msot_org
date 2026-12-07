"use client";

import { useActionState, useState } from "react";

import {
  normalizePlatformHandle,
  PLATFORM_LABELS,
  PROFILE_HANDLE_PLATFORMS,
  type ProfileHandlePlatform,
} from "@campus-msot/core/profiles";

import type { HandleConflictView, StudentHandleView } from "@campus-msot/core/dal";

import { CodeforcesResync } from "@/components/profile/codeforces-card";
import { Input, Select, Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { StatusChip } from "@/components/ui/status-chip";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";
import { formatAbsolute } from "@/lib/format-time";
import {
  correctStudentHandleFormAction,
  resolveHandleConflictFormAction,
} from "@/lib/handle-actions";

/**
 * Platform handles on the student detail Profile tab (Prompt 10.2): current handles, the campus
 * admin / HQ correction form (own campus only; audited as `student.update`), and open conflict flags.
 */
export function StudentHandlesPanel({
  mode,
  studentId,
  handles,
  conflicts,
}: {
  readonly mode: "admin" | "hq";
  readonly studentId: string;
  readonly handles: readonly StudentHandleView[];
  readonly conflicts: readonly HandleConflictView[];
}) {
  const byPlatform = new Map(handles.map((h) => [h.platform, h]));
  return (
    <section className="rounded-card border border-border-subtle bg-card-bg p-5">
      <h2 className="mb-1 text-lg font-semibold">Platform handles</h2>
      <p className="mb-4 text-sm text-text-muted">
        {mode === "hq"
          ? "HQ is view-only. The campus manager corrects handles and resolves conflicts."
          : "Correct a handle when a student linked the wrong account. A handle can belong to only one student."}
      </p>

      <dl
        className="mb-5 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3"
        data-testid="student-handles"
      >
        {PROFILE_HANDLE_PLATFORMS.map((platform) => {
          const h = byPlatform.get(platform);
          return (
            <div key={platform}>
              <dt className="text-text-muted">{PLATFORM_LABELS[platform]}</dt>
              <dd className="flex flex-wrap items-center gap-2">
                {h ? (
                  <>
                    <SafeExternalLink href={h.url}>{h.handle}</SafeExternalLink>
                    {h.ownershipVerified === false ? (
                      <StatusChip tone="warning" size="sm">
                        Unverified
                      </StatusChip>
                    ) : null}
                  </>
                ) : (
                  <span className="text-text-muted">Not linked</span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>

      {mode === "admin" && byPlatform.has("codeforces") ? (
        <CodeforcesResync mode={mode} studentId={studentId} />
      ) : null}

      {mode === "admin" ? (
        <HandleCorrectionForm mode={mode} studentId={studentId} handles={byPlatform} />
      ) : null}

      {conflicts.length > 0 ? (
        <div className="mt-6 border-t border-border-subtle pt-4">
          <h3 className="mb-2 text-sm font-semibold">Handle conflicts to resolve</h3>
          <ul className="flex flex-col gap-4" data-testid="handle-conflicts">
            {conflicts.map((c) => (
              <li key={c.id} className="rounded-card border border-border-subtle p-3 text-sm">
                <p>
                  {c.role === "claimant" ? (
                    <>
                      This student tried to link {PLATFORM_LABELS[c.platform]} handle{" "}
                      <strong>{c.attemptedHandle}</strong>, which{" "}
                      {c.otherStudent
                        ? `${c.otherStudent.fullName} (${c.otherStudent.rollNo}) already holds`
                        : "a student on another campus already holds"}
                      .
                    </>
                  ) : (
                    <>
                      {c.otherStudent
                        ? `${c.otherStudent.fullName} (${c.otherStudent.rollNo})`
                        : "A student on another campus"}{" "}
                      tried to link this student&apos;s {PLATFORM_LABELS[c.platform]} handle{" "}
                      <strong>{c.attemptedHandle}</strong>.
                    </>
                  )}
                </p>
                <p className="mt-1 text-text-muted">Raised {formatAbsolute(c.createdAt)}</p>
                {mode === "admin" ? (
                  <ResolveConflictForm mode={mode} studentId={studentId} conflictId={c.id} />
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function HandleCorrectionForm({
  mode,
  studentId,
  handles,
}: {
  readonly mode: "admin" | "hq";
  readonly studentId: string;
  readonly handles: ReadonlyMap<ProfileHandlePlatform, StudentHandleView>;
}) {
  const [state, formAction] = useActionState(correctStudentHandleFormAction, initialFormState);
  const [platform, setPlatform] = useState<ProfileHandlePlatform>(
    (submittedValue(state, "platform") as ProfileHandlePlatform | undefined) ?? "github",
  );
  const [value, setValue] = useState(submittedValue(state, "value") ?? "");
  const preview = value.trim() ? normalizePlatformHandle(platform, value) : null;
  const current = handles.get(platform);
  const prefix = "handle-";

  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <input type="hidden" name="zone" value={mode} />
      <input type="hidden" name="studentId" value={studentId} />
      <FormStatusMessage
        state={state}
        fieldLabels={{ platform: "Platform", value: "Handle or link", handle: "Handle" }}
        idPrefix={prefix}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          id={`${prefix}platform`}
          name="platform"
          label="Platform"
          options={PROFILE_HANDLE_PLATFORMS.map((p) => ({ value: p, label: PLATFORM_LABELS[p] }))}
          value={platform}
          error={fieldError(state, "platform")}
          onChange={(e) => setPlatform(e.target.value as ProfileHandlePlatform)}
        />
        <Input
          id={`${prefix}value`}
          name="value"
          label="Handle or profile link"
          maxLength={300}
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          error={fieldError(state, "value") ?? fieldError(state, "handle")}
          hint={
            preview
              ? preview.ok
                ? `Will be saved as ${preview.value.url}`
                : preview.error.message
              : current
                ? `Currently ${current.handle}.`
                : "Not linked yet."
          }
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <SubmitButton name="intent" value="save" loadingText="Saving…">
          Save handle
        </SubmitButton>
        {current ? (
          <SubmitButton name="intent" value="clear" variant="secondary" loadingText="Removing…">
            Remove {PLATFORM_LABELS[platform]}
          </SubmitButton>
        ) : null}
      </div>
    </form>
  );
}

function ResolveConflictForm({
  mode,
  studentId,
  conflictId,
}: {
  readonly mode: "admin" | "hq";
  readonly studentId: string;
  readonly conflictId: string;
}) {
  const [state, formAction] = useActionState(resolveHandleConflictFormAction, initialFormState);
  const prefix = `conflict-${conflictId}-`;
  return (
    <form action={formAction} noValidate className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="zone" value={mode} />
      <input type="hidden" name="studentId" value={studentId} />
      <input type="hidden" name="conflictId" value={conflictId} />
      <FormStatusMessage state={state} fieldLabels={{ note: "Note" }} idPrefix={prefix} />
      <Textarea
        id={`${prefix}note`}
        name="note"
        label="Resolution note (optional)"
        rows={2}
        maxLength={500}
        error={fieldError(state, "note")}
        defaultValue={submittedValue(state, "note") ?? ""}
      />
      <div>
        <SubmitButton variant="secondary" size="sm" loadingText="Resolving…">
          Mark resolved
        </SubmitButton>
      </div>
    </form>
  );
}
