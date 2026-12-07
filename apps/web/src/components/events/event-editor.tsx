"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import {
  EVENT_CATEGORIES,
  EVENT_VISIBILITIES,
  type EventFields,
} from "@campus-msot/core/events/input";

import { createEvent, deleteEvent, updateEvent, type EventActionResult } from "@/lib/event-actions";

export interface EventEditorInitial {
  readonly id: string;
  readonly campusId: string | null;
  readonly fields: EventFields;
  readonly creatorName: string;
  readonly updaterName: string;
}

export interface EventEditorProps {
  readonly zone: "admin" | "hq";
  readonly campusName?: string;
  readonly campusId?: string;
  readonly campuses: readonly { id: string; name: string }[];
  readonly initial?: EventEditorInitial;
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

function toIstDateTimeLocal(value: Date | undefined): string {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}T${pick("hour")}:${pick("minute")}`;
}

function parseIstDateTimeLocal(raw: string): Date {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}:00+05:30`);
  }
  return new Date(trimmed);
}

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 160);
}

export function EventEditor({ zone, campusName, campusId, campuses, initial }: EventEditorProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [slugValue, setSlugValue] = useState(initial?.fields.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(initial));
  const [selectedCampus, setSelectedCampus] = useState<string>(
    initial ? (initial.campusId ?? "") : (campusId ?? ""),
  );

  const base = `/${zone}/events`;
  const fields = initial?.fields;

  function report(result: EventActionResult, success: string) {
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
      const nextFields: EventFields = {
        slug: entryText(form.get("slug")).trim().toLowerCase(),
        title: entryText(form.get("title")),
        descriptionMd: entryText(form.get("descriptionMd")),
        posterUrl: optionalText(form.get("posterUrl")),
        registrationUrl: entryText(form.get("registrationUrl")),
        startsAt: parseIstDateTimeLocal(entryText(form.get("startsAt"))),
        endsAt: parseIstDateTimeLocal(entryText(form.get("endsAt"))),
        category: entryText(form.get("category")) as EventFields["category"],
        visibility: entryText(form.get("visibility")) as EventFields["visibility"],
        speakerName: optionalText(form.get("speakerName")),
        speakerConsent: form.get("speakerConsent") === "on",
      };

      const targetCampus =
        zone === "hq" ? (selectedCampus === "" ? null : selectedCampus) : undefined;

      if (initial) {
        const result = await updateEvent({
          id: initial.id,
          fields: nextFields,
          ...(zone === "hq" ? { campusId: targetCampus } : {}),
        });
        report(result, "Event updated.");
      } else {
        const result = await createEvent({
          fields: nextFields,
          ...(zone === "hq" ? { campusId: targetCampus } : {}),
        });
        if (!result.ok || !result.id) {
          setMessage(result.message ?? "Could not create event.");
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
      const result = await deleteEvent({ id: initial.id });
      if (!result.ok) {
        setMessage(result.message ?? "Could not delete event.");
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
        <h1 className="text-2xl font-semibold">{initial ? fields?.title : "New event"}</h1>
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
          <span>Title</span>
          <input
            className={inputClass}
            name="title"
            required
            defaultValue={fields?.title ?? ""}
            onChange={(e) => {
              if (!slugTouched) {
                setSlugValue(slugifyTitle(e.target.value));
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
            placeholder="e.g. spring-system-design-webinar"
          />
        </label>

        <label className={labelClass}>
          <span>Category</span>
          <select
            className={inputClass}
            name="category"
            defaultValue={fields?.category ?? "webinar"}
          >
            {EVENT_CATEGORIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>

        <label className={labelClass}>
          <span>Visibility</span>
          <select
            className={inputClass}
            name="visibility"
            defaultValue={fields?.visibility ?? "members"}
          >
            {EVENT_VISIBILITIES.map((item) => (
              <option key={item} value={item}>
                {item === "public" ? "public (listed on /events)" : "members (campus portal only)"}
              </option>
            ))}
          </select>
        </label>

        {zone === "hq" ? (
          <label className={labelClass}>
            <span>Campus scope</span>
            <select
              className={inputClass}
              name="campusId"
              value={selectedCampus}
              onChange={(e) => setSelectedCampus(e.target.value)}
            >
              <option value="">Global (All campuses)</option>
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="space-y-1 text-sm">
            <span className="font-medium">Campus scope</span>
            <p className="rounded-md border border-border-subtle bg-surface-sunken px-3 py-2 text-text-muted">
              {campusName ?? "Assigned campus"}
            </p>
          </div>
        )}

        <label className={labelClass}>
          <span>Registration URL (HTTPS)</span>
          <input
            className={inputClass}
            name="registrationUrl"
            type="url"
            required
            defaultValue={fields?.registrationUrl ?? ""}
            placeholder="https://events.mirai.test/register"
          />
        </label>

        <label className={labelClass}>
          <span>Starts at (IST)</span>
          <input
            className={inputClass}
            name="startsAt"
            type="datetime-local"
            required
            defaultValue={toIstDateTimeLocal(fields?.startsAt)}
          />
        </label>

        <label className={labelClass}>
          <span>Ends at (IST)</span>
          <input
            className={inputClass}
            name="endsAt"
            type="datetime-local"
            required
            defaultValue={toIstDateTimeLocal(fields?.endsAt)}
          />
        </label>

        <label className={labelClass}>
          <span>Poster URL (HTTPS, optional)</span>
          <input
            className={inputClass}
            name="posterUrl"
            type="url"
            defaultValue={fields?.posterUrl ?? ""}
            placeholder="https://cdn.mirai.test/poster.png"
          />
        </label>

        <label className={labelClass}>
          <span>Speaker name (optional)</span>
          <input
            className={inputClass}
            name="speakerName"
            defaultValue={fields?.speakerName ?? ""}
            placeholder="e.g. Dr. Ananya Rao"
          />
        </label>
      </div>

      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          name="speakerConsent"
          defaultChecked={fields?.speakerConsent ?? false}
        />
        <span>Speaker consents to their name appearing on public events (OQ-28)</span>
      </label>

      <label className={`${labelClass} block`}>
        <span>Description</span>
        <textarea
          className={inputClass}
          name="descriptionMd"
          rows={5}
          required
          defaultValue={fields?.descriptionMd ?? ""}
        />
      </label>

      <div className="flex flex-wrap gap-3">
        <button
          className="rounded-md bg-primary-solid px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-solid-hover disabled:opacity-50"
          type="submit"
          disabled={busy}
        >
          {initial ? "Save changes" : "Create event"}
        </button>
        {initial && (
          <button
            className="rounded-md border border-border-strong px-4 py-2 text-sm font-medium hover:bg-surface-sunken disabled:opacity-50"
            type="button"
            disabled={busy}
            onClick={() => void handleDelete()}
          >
            Delete event
          </button>
        )}
      </div>
    </form>
  );
}
