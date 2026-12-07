"use client";

import { useActionState } from "react";

import { Checkbox, Input, Select } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { fieldError, initialFormState, submittedValue, type FormState } from "@/lib/form-state";
import {
  addEmailDomainFormAction,
  setEmailDomainActiveFormAction,
  updateAccessSettingsFormAction,
  updateRateLimitSettingsFormAction,
  updateSecuritySettingsFormAction,
  updateStalenessSettingsFormAction,
} from "@/lib/hq-settings-actions";

function field(state: FormState, prefix: string, name: string, initial?: string | number | null) {
  return {
    id: `${prefix}${name}`,
    name,
    error: fieldError(state, name),
    defaultValue:
      submittedValue(state, name) ??
      (initial === null || initial === undefined ? "" : String(initial)),
  };
}

export interface CampusOption {
  readonly value: string;
  readonly label: string;
}

export function AddDomainForm({
  kind,
  campuses,
}: {
  kind: "student" | "staff";
  campuses: readonly CampusOption[];
}) {
  const [state, formAction] = useActionState(addEmailDomainFormAction, initialFormState);
  const prefix = `domain-${kind}-`;
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <FormStatusMessage
        state={state}
        fieldLabels={{ domain: "Domain", campusHintId: "Campus hint" }}
        idPrefix={prefix}
      />
      <input type="hidden" name="kind" value={kind} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label={`New ${kind} domain`}
          required
          maxLength={253}
          autoComplete="off"
          placeholder={kind === "student" ? "students.mirai.edu" : "staff.mirai.edu"}
          hint="A bare domain. Type “*.” first only to allow every subdomain."
          {...field(state, prefix, "domain")}
        />
        <Select
          label="Campus hint"
          placeholder="No campus hint"
          options={campuses}
          hint="Optional. Which campus usually uses this domain."
          {...field(state, prefix, "campusHintId")}
        />
      </div>
      <div>
        <SubmitButton size="sm" loadingText="Adding…">
          Add {kind} domain
        </SubmitButton>
      </div>
    </form>
  );
}

export function DomainActiveForm({
  domainId,
  domain,
  active,
}: {
  domainId: string;
  domain: string;
  active: boolean;
}) {
  const [state, formAction] = useActionState(setEmailDomainActiveFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col items-end gap-2">
      <FormStatusMessage state={state} />
      <input type="hidden" name="domainId" value={domainId} />
      <input type="hidden" name="active" value={active ? "false" : "true"} />
      <SubmitButton
        size="sm"
        variant={active ? "secondary" : "primary"}
        loadingText="Saving…"
        aria-label={`${active ? "Deactivate" : "Reactivate"} ${domain}`}
      >
        {active ? "Deactivate" : "Reactivate"}
      </SubmitButton>
    </form>
  );
}

export function AccessForm({
  crossCampus,
  studentScope,
}: {
  crossCampus: boolean;
  studentScope: string;
}) {
  const [state, formAction] = useActionState(updateAccessSettingsFormAction, initialFormState);
  const prefix = "access-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <FormStatusMessage
        state={state}
        fieldLabels={{ studentScope: "Leaderboard scope" }}
        idPrefix={prefix}
      />
      <Checkbox
        id={`${prefix}crossCampus`}
        name="crossCampus"
        label="Students may browse permitted profile fields of other campuses (cross-campus directory)"
        defaultChecked={crossCampus}
      />
      <Select
        label="Leaderboard scope for students"
        required
        options={[
          { value: "cohort", label: "Cohort: own campus and batch (default)" },
          { value: "campus", label: "Campus: own campus" },
          { value: "all", label: "All campuses" },
        ]}
        {...field(state, prefix, "studentScope", studentScope)}
      />
      <div>
        <SubmitButton size="sm" loadingText="Saving…">
          Save access settings
        </SubmitButton>
      </div>
    </form>
  );
}

export function StalenessForm({ apiHours, manualDays }: { apiHours: number; manualDays: number }) {
  const [state, formAction] = useActionState(updateStalenessSettingsFormAction, initialFormState);
  const prefix = "staleness-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <FormStatusMessage
        state={state}
        fieldLabels={{ apiHours: "API data", manualDays: "Manual data" }}
        idPrefix={prefix}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="API data is stale after (hours)"
          type="number"
          min={1}
          max={8760}
          required
          {...field(state, prefix, "apiHours", apiHours)}
        />
        <Input
          label="Manual data is stale after (days)"
          type="number"
          min={1}
          max={365}
          required
          {...field(state, prefix, "manualDays", manualDays)}
        />
      </div>
      <div>
        <SubmitButton size="sm" loadingText="Saving…">
          Save staleness thresholds
        </SubmitButton>
      </div>
    </form>
  );
}

export interface RateLimitValues {
  readonly loginPerEmail: { limit: number; windowMinutes: number };
  readonly loginPerIp: { limit: number; windowMinutes: number };
  readonly activationPerEmail: { limit: number; windowMinutes: number };
  readonly activationPerIp: { limit: number; windowMinutes: number };
  readonly resetPerEmail: { limit: number; windowMinutes: number };
  readonly rollNumberAttemptsPerToken: number;
}

const RATE_ROWS = [
  ["loginPerEmail", "Sign-in attempts per email"],
  ["loginPerIp", "Sign-in attempts per IP address"],
  ["activationPerEmail", "Activation requests per email"],
  ["activationPerIp", "Activation requests per IP address"],
  ["resetPerEmail", "Password-reset requests per email"],
] as const;

export function RateLimitsForm({ values }: { values: RateLimitValues }) {
  const [state, formAction] = useActionState(updateRateLimitSettingsFormAction, initialFormState);
  const prefix = "rate-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <FormStatusMessage state={state} idPrefix={prefix} />
      {RATE_ROWS.map(([key, label]) => (
        <fieldset
          key={key}
          className="grid gap-3 rounded-control border border-border-subtle p-3 sm:grid-cols-2"
        >
          <legend className="px-1 text-sm font-medium">{label}</legend>
          <Input
            label={`${label}: limit`}
            type="number"
            min={1}
            max={10000}
            required
            {...field(state, prefix, `${key}Limit`, values[key].limit)}
          />
          <Input
            label={`${label}: window (minutes)`}
            type="number"
            min={1}
            max={1440}
            required
            {...field(state, prefix, `${key}Minutes`, values[key].windowMinutes)}
          />
        </fieldset>
      ))}
      <Input
        label="Wrong roll-number attempts per activation link"
        type="number"
        min={1}
        max={100}
        required
        {...field(state, prefix, "rollNumberAttemptsPerToken", values.rollNumberAttemptsPerToken)}
      />
      <div>
        <SubmitButton size="sm" loadingText="Saving…">
          Save rate limits
        </SubmitButton>
      </div>
    </form>
  );
}

export function SecurityForm({ requireMfa }: { requireMfa: boolean }) {
  const [state, formAction] = useActionState(updateSecuritySettingsFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <FormStatusMessage state={state} />
      <Checkbox
        id="security-requireMfaForCampusAdmins"
        name="requireMfaForCampusAdmins"
        label="Require an authenticator app (TOTP) for campus admins"
        hint="Campus admins without TOTP are sent to set it up before they can use Campus MSOT; staff invites then ask for it on acceptance."
        defaultChecked={requireMfa}
      />
      <div>
        <SubmitButton size="sm" loadingText="Saving…">
          Save security settings
        </SubmitButton>
      </div>
    </form>
  );
}
