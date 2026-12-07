"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import type { OpportunityFields } from "@campus-msot/core/opportunities";

import {
  createOpportunity,
  deleteOpportunity,
  setOpportunityStatus,
  updateOpportunity,
  type OpportunityActionResult,
} from "@/lib/opportunity-actions";

export interface OpportunityEditorInitial {
  readonly id: string;
  readonly fields: OpportunityFields;
  readonly targetCampusIds: readonly string[];
  readonly targetsAll: boolean;
  readonly publishStatus: "draft" | "published" | "archived";
  readonly creatorName: string;
  readonly updaterName: string;
  readonly ownerCampusId: string | null;
  readonly ownerScope: "campus" | "global";
}
export interface OpportunityEditorProps {
  readonly zone: "admin" | "hq";
  readonly campusName?: string;
  readonly campusId?: string;
  readonly campuses: readonly { id: string; name: string }[];
  readonly initial?: OpportunityEditorInitial;
}
const categories = ["hackathon", "fellowship", "internship", "job", "other"] as const;
const subcategories = [
  "campus_ambassador",
  "workshop",
  "competition",
  "event",
  "community",
  "programme",
  "other",
] as const;
const modes = ["remote", "hybrid", "onsite"] as const;
const periods = ["hour", "month", "year", "total", "stipend_total"] as const;
const genders = ["any", "women_only", "women_and_nonbinary", "other"] as const;
const entryText = (value: FormDataEntryValue | null): string =>
  typeof value === "string" ? value : "";
const list = (value: FormDataEntryValue | null): string[] =>
  entryText(value)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
const optional = (value: FormDataEntryValue | null): string | null => {
  const text = entryText(value).trim();
  return text || null;
};
const number = (value: FormDataEntryValue | null): number | null => {
  const text = optional(value);
  return text === null ? null : Number(text);
};
const date = (value: FormDataEntryValue | null): Date | null => {
  const text = optional(value);
  return text === null ? null : new Date(text);
};
const dateInput = (value: Date | null) => (value ? value.toISOString().slice(0, 16) : "");
const inputClass = "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] p-2";
const labelClass = "space-y-1 text-sm font-medium";

function collectFields(form: FormData): OpportunityFields {
  return {
    category: form.get("category") as OpportunityFields["category"],
    subcategory: optional(form.get("subcategory")) as OpportunityFields["subcategory"],
    title: entryText(form.get("title")),
    organiser: entryText(form.get("organiser")),
    descriptionMd: entryText(form.get("descriptionMd")),
    applyUrl: entryText(form.get("applyUrl")),
    sourceUrl: optional(form.get("sourceUrl")),
    mode: optional(form.get("mode")) as OpportunityFields["mode"],
    locations: list(form.get("locations")),
    isPaid: form.get("isPaid") === "" ? null : form.get("isPaid") === "true",
    compMin: number(form.get("compMin")),
    compMax: number(form.get("compMax")),
    currency: optional(form.get("currency")),
    compPeriod: optional(form.get("compPeriod")) as OpportunityFields["compPeriod"],
    opensAt: date(form.get("opensAt")),
    deadlineAt: date(form.get("deadlineAt")),
    deadlineTz: entryText(form.get("deadlineTz")),
    startsOn: optional(form.get("startsOn")),
    endsOn: optional(form.get("endsOn")),
    eligYears: list(form.get("eligYears")).map(Number),
    eligDegrees: list(form.get("eligDegrees")),
    eligBranches: list(form.get("eligBranches")),
    eligMinAge: number(form.get("eligMinAge")),
    eligMaxAge: number(form.get("eligMaxAge")),
    eligGender: form.get("eligGender") as OpportunityFields["eligGender"],
    eligGenderNote: optional(form.get("eligGenderNote")),
    eligRegions: list(form.get("eligRegions")),
    experienceLevel: optional(form.get("experienceLevel")),
    skills: list(form.get("skills")),
    requiredDocuments: list(form.get("requiredDocuments")),
    eligibilityNotes: optional(form.get("eligibilityNotes")),
    contact: optional(form.get("contact")),
    bannerUrl: optional(form.get("bannerUrl")),
  };
}

export function OpportunityEditor({
  zone,
  campusName,
  campusId,
  campuses,
  initial,
}: OpportunityEditorProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [all, setAll] = useState(initial?.targetsAll ?? false);
  const [status, setStatus] = useState(initial?.publishStatus ?? "draft");
  const editable =
    !initial ||
    zone === "hq" ||
    (initial.ownerScope === "campus" && initial.ownerCampusId === campusId);
  const base = `/${zone}/opportunities`;
  const fields = initial?.fields;

  function report(result: OpportunityActionResult, success: string) {
    if (!result.ok) {
      setMessage(result.message ?? "Operation failed.");
      return;
    }
    setMessage(success);
    router.refresh();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editable) return;
    setBusy(true);
    setMessage("");
    try {
      const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      const form = new FormData(event.currentTarget);
      const targetCampusIds =
        zone === "admin" ? [] : all ? [] : form.getAll("targetCampusIds").map(String);
      const payload = {
        fields: collectFields(form),
        targetCampusIds,
        targetsAll: zone === "hq" && all,
      };
      const result = initial
        ? await updateOpportunity({ ...payload, id: initial.id })
        : await createOpportunity(payload);
      if (!result.ok || !result.id) {
        setMessage(result.message ?? "Save failed.");
        return;
      }
      if (submitter?.value === "publish") {
        const published = await setOpportunityStatus({ id: result.id, status: "published" });
        if (!published.ok) {
          setMessage(published.message ?? "Saved as draft; publishing failed.");
          return;
        }
        setStatus("published");
      }
      setMessage(submitter?.value === "publish" ? "Published." : "Draft saved.");
      if (!initial) router.push(`${base}/${result.id}`);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }
  async function changeStatus(next: "draft" | "published" | "archived") {
    if (!initial) return;
    setBusy(true);
    try {
      const result = await setOpportunityStatus({ id: initial.id, status: next });
      if (result.ok) setStatus(next);
      report(result, `Status changed to ${next}.`);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!initial || !window.confirm("Delete this listing?")) return;
    setBusy(true);
    try {
      const result = await deleteOpportunity({ id: initial.id });
      if (result.ok) router.push(base);
      report(result, "Listing deleted.");
    } finally {
      setBusy(false);
    }
  }
  const textField = (name: keyof OpportunityFields, label: string, required = false) => (
    <label className={labelClass} key={name}>
      {label}
      <input
        className={inputClass}
        name={name}
        defaultValue={String(fields?.[name] ?? "")}
        required={required}
        disabled={!editable}
      />
    </label>
  );
  const numberField = (
    name: keyof OpportunityFields,
    label: string,
    min?: number,
    max?: number,
  ) => (
    <label className={labelClass} key={name}>
      {label}
      <input
        className={inputClass}
        type="number"
        name={name}
        min={min}
        max={max}
        defaultValue={String(fields?.[name] ?? "")}
        disabled={!editable}
      />
    </label>
  );
  const selectField = (
    name: keyof OpportunityFields,
    label: string,
    options: readonly string[],
    allowEmpty = false,
  ) => (
    <label className={labelClass} key={name}>
      {label}
      <select
        className={inputClass}
        name={name}
        defaultValue={String(fields?.[name] ?? "")}
        disabled={!editable}
      >
        {allowEmpty && <option value="">Not stated</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {option.replaceAll("_", " ")}
          </option>
        ))}
      </select>
    </label>
  );
  const listField = (name: keyof OpportunityFields, label: string) => (
    <label className={labelClass} key={name}>
      {label} <span className="font-normal">(comma separated)</span>
      <input
        className={inputClass}
        name={name}
        defaultValue={(fields?.[name] as readonly string[] | undefined)?.join(", ") ?? ""}
        disabled={!editable}
      />
    </label>
  );
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">
          {initial ? "Edit opportunity" : "New opportunity"}
        </h1>
        {initial && (
          <p className="text-sm">
            Status: {status} · Created by {initial.creatorName} · Updated by {initial.updaterName}
          </p>
        )}
        {zone === "admin" && (
          <p className="text-sm">Campus: {campusName}. Listings target this campus only.</p>
        )}
        {!editable && (
          <p role="status">This HQ listing is visible here and can be edited only by HQ.</p>
        )}
      </div>
      <form onSubmit={(event) => void submit(event)} className="space-y-5">
        <fieldset disabled={!editable || busy} className="grid gap-4 md:grid-cols-2">
          {selectField("category", "Category", categories)}
          {selectField("subcategory", "Subcategory", subcategories, true)}
          {textField("title", "Title", true)}
          {textField("organiser", "Organiser", true)}
          <label className={`${labelClass} md:col-span-2`}>
            Description
            <textarea
              className={inputClass}
              name="descriptionMd"
              rows={5}
              required
              defaultValue={fields?.descriptionMd ?? ""}
            />
          </label>
          {textField("applyUrl", "Apply URL (HTTPS)", true)}
          {textField("sourceUrl", "Source URL (HTTPS)")}
          {selectField("mode", "Mode", modes, true)}
          <label className={labelClass}>
            Compensation status
            <select
              className={inputClass}
              name="isPaid"
              defaultValue={
                fields?.isPaid === null || fields?.isPaid === undefined ? "" : String(fields.isPaid)
              }
            >
              <option value="">Not stated</option>
              <option value="true">Paid</option>
              <option value="false">Unpaid</option>
            </select>
          </label>
          {listField("locations", "Locations")}
          {numberField("compMin", "Compensation minimum", 0)}
          {numberField("compMax", "Compensation maximum", 0)}
          {textField("currency", "Currency (e.g. INR)")}
          {selectField("compPeriod", "Compensation period", periods, true)}
          {(["opensAt", "deadlineAt"] as const).map((name) => (
            <label className={labelClass} key={name}>
              {name === "opensAt" ? "Opens at" : "Deadline"}
              <input
                className={inputClass}
                type="datetime-local"
                name={name}
                defaultValue={dateInput(fields?.[name] ?? null)}
              />
            </label>
          ))}
          <label className={labelClass}>
            Deadline time zone
            <input
              className={inputClass}
              name="deadlineTz"
              required
              defaultValue={fields?.deadlineTz ?? "Asia/Kolkata"}
            />
          </label>
          {(["startsOn", "endsOn"] as const).map((name) => (
            <label className={labelClass} key={name}>
              {name === "startsOn" ? "Starts on" : "Ends on"}
              <input
                className={inputClass}
                type="date"
                name={name}
                defaultValue={fields?.[name] ?? ""}
              />
            </label>
          ))}
          <label className={labelClass}>
            Eligible years (comma separated)
            <input
              className={inputClass}
              name="eligYears"
              defaultValue={fields?.eligYears.join(", ") ?? ""}
            />
          </label>
          {listField("eligDegrees", "Degrees")}
          {listField("eligBranches", "Branches")}
          {numberField("eligMinAge", "Minimum age", 14, 100)}
          {numberField("eligMaxAge", "Maximum age", 14, 100)}
          {selectField("eligGender", "Gender eligibility", genders)}
          {textField("eligGenderNote", "Gender eligibility note")}
          {listField("eligRegions", "Regions")}
          {textField("experienceLevel", "Experience level")}
          {listField("skills", "Skills")}
          {listField("requiredDocuments", "Required documents")}
          {textField("eligibilityNotes", "Eligibility notes")}
          {textField("contact", "Contact")}
          {textField("bannerUrl", "Banner URL (HTTPS)")}
        </fieldset>
        {zone === "hq" && (
          <fieldset disabled={!editable || busy} className="space-y-3 rounded-md border p-4">
            <legend className="font-semibold">Target campuses</legend>
            <label className="flex gap-2">
              <input
                type="checkbox"
                checked={all}
                onChange={(event) => setAll(event.target.checked)}
              />
              All campuses
            </label>
            {!all && (
              <div className="grid gap-2 md:grid-cols-2">
                {campuses.map((campus) => (
                  <label className="flex gap-2" key={campus.id}>
                    <input
                      type="checkbox"
                      name="targetCampusIds"
                      value={campus.id}
                      defaultChecked={initial?.targetCampusIds.includes(campus.id)}
                    />
                    {campus.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        )}
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button
              className="rounded-md border px-4 py-2"
              type="submit"
              value="draft"
              disabled={busy}
            >
              Save draft
            </button>
            <button
              className="rounded-md border px-4 py-2"
              type="submit"
              value="publish"
              disabled={busy}
            >
              Save and publish
            </button>
          </div>
        )}
      </form>
      {initial && editable && (
        <div className="flex flex-wrap gap-2">
          {status !== "published" && (
            <button
              type="button"
              className="rounded-md border px-4 py-2"
              disabled={busy}
              onClick={() => void changeStatus("published")}
            >
              Publish
            </button>
          )}
          {status !== "archived" && (
            <button
              type="button"
              className="rounded-md border px-4 py-2"
              disabled={busy}
              onClick={() => void changeStatus("archived")}
            >
              Archive
            </button>
          )}
          {status !== "draft" && (
            <button
              type="button"
              className="rounded-md border px-4 py-2"
              disabled={busy}
              onClick={() => void changeStatus("draft")}
            >
              Move to draft
            </button>
          )}
          <button
            type="button"
            className="rounded-md border px-4 py-2"
            disabled={busy}
            onClick={() => void remove()}
          >
            Delete
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
