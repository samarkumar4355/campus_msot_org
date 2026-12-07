"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import {
  CLUB_CATEGORIES,
  type ClubFields,
  type ClubMentorInput,
} from "@campus-msot/core/clubs/input";

import { createClub, deleteClub, updateClub, type ClubActionResult } from "@/lib/club-actions";

export interface ClubStudentOption {
  readonly id: string;
  readonly fullName: string;
  readonly rollNo: string;
}

export interface ClubEditorInitial {
  readonly id: string;
  readonly campusId: string;
  readonly fields: ClubFields;
  readonly creatorName: string;
  readonly updaterName: string;
}

export interface ClubEditorProps {
  readonly zone: "admin" | "hq";
  readonly campusName?: string;
  readonly campusId?: string;
  readonly campuses: readonly { id: string; name: string }[];
  readonly studentsByCampus: Readonly<Record<string, readonly ClubStudentOption[]>>;
  readonly initial?: ClubEditorInitial;
}

const inputClass = "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] p-2";
const labelClass = "space-y-1 text-sm font-medium";

function entryText(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}

function optionalText(value: FormDataEntryValue | null): string | null {
  const text = entryText(value).trim();
  return text.length > 0 ? text : null;
}

function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

function parseMentors(raw: string): ClubMentorInput[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [namePart, rolePart] = line.split("|").map((p) => p.trim());
      return {
        name: namePart ?? line,
        ...(rolePart ? { role: rolePart } : {}),
      };
    });
}

function formatMentors(mentors: readonly ClubMentorInput[] | undefined): string {
  if (!mentors || mentors.length === 0) return "";
  return mentors.map((m) => (m.role ? `${m.name} | ${m.role}` : m.name)).join("\n");
}

export function ClubEditor({
  zone,
  campusName,
  campusId,
  campuses,
  studentsByCampus,
  initial,
}: ClubEditorProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [slugValue, setSlugValue] = useState(initial?.fields.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(initial));
  const [selectedCampus, setSelectedCampus] = useState<string>(
    initial?.campusId ?? campusId ?? campuses[0]?.id ?? "",
  );
  const [selectedLead, setSelectedLead] = useState<string>(initial?.fields.leadStudentId ?? "");

  const base = `/${zone}/clubs`;
  const fields = initial?.fields;
  const studentOptions = studentsByCampus[selectedCampus] ?? [];

  function report(result: ClubActionResult, success: string) {
    if (!result.ok) {
      setMessage(result.message ?? "Operation failed.");
      return;
    }
    setMessage(success);
    router.refresh();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const form = new FormData(event.currentTarget);
      const nextFields: ClubFields = {
        slug: entryText(form.get("slug")).trim().toLowerCase(),
        name: entryText(form.get("name")),
        category: entryText(form.get("category")) as ClubFields["category"],
        description: entryText(form.get("description")),
        logoUrl: optionalText(form.get("logoUrl")),
        leadStudentId: selectedLead ? selectedLead : null,
        mentors: parseMentors(entryText(form.get("mentors"))),
      };

      if (initial) {
        const result = await updateClub({
          id: initial.id,
          fields: nextFields,
          ...(zone === "hq" ? { campusId: selectedCampus } : {}),
        });
        report(result, "Club updated.");
      } else {
        const result = await createClub({
          fields: nextFields,
          ...(zone === "hq" ? { campusId: selectedCampus } : {}),
        });
        if (!result.ok || !result.id) {
          setMessage(result.message ?? "Could not create club.");
          return;
        }
        router.push(`${base}/${result.id}`);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!initial) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await deleteClub({ id: initial.id });
      if (!result.ok) {
        setMessage(result.message ?? "Could not delete club.");
        return;
      }
      router.push(base);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-5" onSubmit={(e) => void handleSubmit(e)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{initial ? fields?.name : "New club"}</h1>
        {initial && (
          <p className="text-sm text-text-muted">
            Created by {initial.creatorName} · Updated by {initial.updaterName}
          </p>
        )}
      </div>

      {message && (
        <p className="rounded-md border border-border-subtle p-3 text-sm" role="status">
          {message}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <label className={labelClass}>
          <span>Name</span>
          <input
            className={inputClass}
            name="name"
            required
            defaultValue={fields?.name ?? ""}
            onChange={(e) => {
              if (!slugTouched) {
                setSlugValue(slugifyName(e.target.value));
              }
            }}
          />
        </label>

        <label className={labelClass}>
          <span>Slug</span>
          <input
            className={inputClass}
            name="slug"
            required
            value={slugValue}
            onChange={(e) => {
              setSlugTouched(true);
              setSlugValue(e.target.value);
            }}
            placeholder="e.g. kaizen-tech"
          />
        </label>

        <label className={labelClass}>
          <span>Category</span>
          <select
            className={inputClass}
            name="category"
            defaultValue={fields?.category ?? "technical"}
          >
            {CLUB_CATEGORIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>

        {zone === "hq" ? (
          <label className={labelClass}>
            <span>Campus</span>
            <select
              className={inputClass}
              name="campusId"
              value={selectedCampus}
              onChange={(e) => {
                setSelectedCampus(e.target.value);
                setSelectedLead("");
              }}
            >
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="space-y-1 text-sm">
            <span className="font-medium">Campus</span>
            <p className="rounded-md border border-border-subtle bg-surface-sunken px-3 py-2 text-text-muted">
              {campusName ?? "Assigned campus"}
            </p>
          </div>
        )}

        <label className={labelClass}>
          <span>Club lead (optional)</span>
          <select
            className={inputClass}
            name="leadStudentId"
            value={selectedLead}
            onChange={(e) => setSelectedLead(e.target.value)}
          >
            <option value="">No lead assigned</option>
            {studentOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName} ({s.rollNo})
              </option>
            ))}
          </select>
        </label>

        <label className={labelClass}>
          <span>Logo URL (HTTPS, optional)</span>
          <input
            className={inputClass}
            name="logoUrl"
            type="url"
            defaultValue={fields?.logoUrl ?? ""}
            placeholder="https://cdn.mirai.test/club-logo.png"
          />
        </label>
      </div>

      <label className={`${labelClass} block`}>
        <span>Description</span>
        <textarea
          className={inputClass}
          name="description"
          rows={4}
          required
          defaultValue={fields?.description ?? ""}
        />
      </label>

      <label className={`${labelClass} block`}>
        <span>Mentors (optional, one per line: Name | Role)</span>
        <textarea
          className={inputClass}
          name="mentors"
          rows={3}
          defaultValue={formatMentors(fields?.mentors)}
          placeholder="Prof. Sharma | Faculty Advisor"
        />
      </label>

      <div className="flex flex-wrap gap-3">
        <button
          className="rounded-md bg-primary-solid px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-solid-hover disabled:opacity-50"
          type="submit"
          disabled={busy}
        >
          {initial ? "Save changes" : "Create club"}
        </button>
        {initial && (
          <button
            className="rounded-md border border-border-strong px-4 py-2 text-sm font-medium hover:bg-surface-sunken disabled:opacity-50"
            type="button"
            disabled={busy}
            onClick={() => void handleDelete()}
          >
            Delete club
          </button>
        )}
      </div>
    </form>
  );
}
