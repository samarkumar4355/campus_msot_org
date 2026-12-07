"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { createSnapshot, hideSnapshot } from "@/lib/snapshot-actions";

interface SnapshotControlsProps {
  readonly snapshots: readonly {
    id: string;
    label: string;
    status: string;
    hiddenAt: Date | null;
  }[];
}

export function SnapshotControls({ snapshots }: SnapshotControlsProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  return (
    <section
      className="space-y-3 rounded-card border border-border-subtle bg-card-bg p-4"
      aria-labelledby="new-snapshot-heading"
    >
      <h2 id="new-snapshot-heading" className="text-lg font-semibold">
        New quarterly snapshot
      </h2>
      <p className="text-sm text-text-muted">
        Creating a snapshot recomputes scores and ranks before freezing them. Recent authentication
        is required.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            const result = await createSnapshot({ label, note: note.trim() || null });
            setMessage(
              result.ok
                ? `${result.data.label} queued. Refresh to see its status.`
                : result.message,
            );
            if (result.ok) {
              setLabel("");
              setNote("");
              router.refresh();
            }
          });
        }}
        className="flex flex-wrap items-end gap-3"
      >
        <label className="flex flex-col gap-1 text-sm">
          Quarter label
          <input
            className="rounded border border-border-strong bg-surface px-3 py-2"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="2026-Q4"
            pattern="[0-9]{4}-Q[1-4]"
            required
          />
        </label>
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
          Note (optional)
          <input
            className="rounded border border-border-strong bg-surface px-3 py-2"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={1000}
          />
        </label>
        <button
          className="rounded bg-primary-solid px-4 py-2 text-on-primary disabled:opacity-50"
          disabled={pending}
        >
          Create snapshot
        </button>
      </form>
      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
      <ul className="space-y-2">
        {snapshots.map((snapshot) => (
          <li
            key={snapshot.id}
            className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2 text-sm"
          >
            <span>
              {snapshot.label} · {snapshot.status}
              {snapshot.hiddenAt ? " · hidden" : ""}
            </span>
            {snapshot.status === "complete" && !snapshot.hiddenAt ? (
              <button
                className="text-accent-text underline disabled:opacity-50"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const result = await hideSnapshot({ id: snapshot.id });
                    setMessage(result.ok ? `${snapshot.label} hidden.` : result.message);
                    if (result.ok) router.refresh();
                  })
                }
              >
                Hide
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
