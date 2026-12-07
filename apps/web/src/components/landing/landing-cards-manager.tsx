"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import type { LandingCardFields } from "@campus-msot/core/landing/input";

import { createLandingCard, deleteLandingCard, updateLandingCard } from "@/lib/landing-actions";

export interface LandingCardRecord {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly link: string;
  readonly imageUrl: string | null;
  readonly order: number;
  readonly active: boolean;
  readonly creatorName: string;
  readonly updaterName: string;
}

export interface LandingCardsManagerProps {
  readonly cards: readonly LandingCardRecord[];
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

function collectCardFields(form: FormData): LandingCardFields {
  return {
    title: entryText(form.get("title")),
    description: entryText(form.get("description")),
    link: entryText(form.get("link")),
    imageUrl: optionalText(form.get("imageUrl")),
    order: Number(entryText(form.get("order")) || "0"),
    active: form.get("active") === "on",
  };
}

function ExistingCardForm({ card }: { readonly card: LandingCardRecord }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const fields = collectCardFields(new FormData(event.currentTarget));
      const res = await updateLandingCard({ id: card.id, fields });
      if (!res.ok) {
        setMessage(res.message ?? "Could not update card.");
        return;
      }
      setMessage("Card saved.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    setMessage("");
    try {
      const res = await deleteLandingCard({ id: card.id });
      if (!res.ok) {
        setMessage(res.message ?? "Could not delete card.");
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-3 rounded-card border border-border-subtle bg-card-bg p-4"
      onSubmit={(e) => void handleSave(e)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{card.title}</h3>
        <span className="text-xs text-text-muted">
          Created by {card.creatorName} · Updated by {card.updaterName}
        </span>
      </div>

      {message && (
        <p className="text-sm text-foreground" role="status">
          {message}
        </p>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <label className={labelClass}>
          <span>Title</span>
          <input className={inputClass} name="title" required defaultValue={card.title} />
        </label>
        <label className={labelClass}>
          <span>Link (internal path or HTTPS URL)</span>
          <input className={inputClass} name="link" required defaultValue={card.link} />
        </label>
        <label className={labelClass}>
          <span>Image URL (HTTPS, optional)</span>
          <input
            className={inputClass}
            name="imageUrl"
            type="url"
            defaultValue={card.imageUrl ?? ""}
          />
        </label>
        <label className={labelClass}>
          <span>Order</span>
          <input
            className={inputClass}
            name="order"
            type="number"
            min={0}
            required
            defaultValue={card.order}
          />
        </label>
      </div>

      <label className={`${labelClass} block`}>
        <span>Description</span>
        <textarea
          className={inputClass}
          name="description"
          rows={2}
          required
          defaultValue={card.description}
        />
      </label>

      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="active" defaultChecked={card.active} />
        <span>Active on landing page</span>
      </label>

      <div className="flex flex-wrap gap-2">
        <button
          className="rounded-md bg-primary-solid px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-solid-hover disabled:opacity-50"
          type="submit"
          disabled={busy}
        >
          Save card
        </button>
        <button
          className="rounded-md border border-border-strong px-3 py-1.5 text-sm font-medium hover:bg-surface-sunken disabled:opacity-50"
          type="button"
          disabled={busy}
          onClick={() => void handleDelete()}
        >
          Delete card
        </button>
      </div>
    </form>
  );
}

export function LandingCardsManager({ cards }: LandingCardsManagerProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    setBusy(true);
    setMessage("");
    try {
      const fields = collectCardFields(new FormData(formEl));
      const res = await createLandingCard({ fields });
      if (!res.ok) {
        setMessage(res.message ?? "Could not create card.");
        return;
      }
      formEl.reset();
      setMessage("Landing card added.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <form
        className="space-y-4 rounded-card border border-border-subtle bg-card-bg p-5"
        onSubmit={(e) => void handleCreate(e)}
      >
        <h2 className="text-lg font-semibold">Add landing card</h2>
        {message && (
          <p className="rounded-md border border-border-subtle p-2 text-sm" role="status">
            {message}
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          <label className={labelClass}>
            <span>Title</span>
            <input className={inputClass} name="title" required placeholder="e.g. Public Events" />
          </label>
          <label className={labelClass}>
            <span>Link (internal path or HTTPS URL)</span>
            <input
              className={inputClass}
              name="link"
              required
              placeholder="/events or https://..."
            />
          </label>
          <label className={labelClass}>
            <span>Image URL (HTTPS, optional)</span>
            <input
              className={inputClass}
              name="imageUrl"
              type="url"
              placeholder="https://cdn.mirai.test/card.png"
            />
          </label>
          <label className={labelClass}>
            <span>Order</span>
            <input className={inputClass} name="order" type="number" min={0} defaultValue={0} />
          </label>
        </div>
        <label className={`${labelClass} block`}>
          <span>Description</span>
          <textarea
            className={inputClass}
            name="description"
            rows={2}
            required
            placeholder="Short description shown on the home page"
          />
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="active" defaultChecked />
          <span>Active on landing page</span>
        </label>
        <button
          className="rounded-md bg-primary-solid px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-solid-hover disabled:opacity-50"
          type="submit"
          disabled={busy}
        >
          Add card
        </button>
      </form>

      <section aria-labelledby="existing-cards-heading" className="space-y-3">
        <h2 id="existing-cards-heading" className="text-lg font-semibold">
          Configured cards ({cards.length})
        </h2>
        {cards.length === 0 ? (
          <p className="text-sm text-text-muted">No landing cards configured yet.</p>
        ) : (
          <div className="space-y-3">
            {cards.map((card) => (
              <ExistingCardForm key={card.id} card={card} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
