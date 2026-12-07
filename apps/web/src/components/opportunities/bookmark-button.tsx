"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { setOpportunityBookmark } from "@/lib/student-opportunity-actions";

export function BookmarkButton({ id, saved }: { readonly id: string; readonly saved: boolean }) {
  const router = useRouter();
  const [active, setActive] = useState(saved);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  function toggle() {
    startTransition(async () => {
      try {
        await setOpportunityBookmark(id, !active);
        setActive(!active);
        setError("");
        router.refresh();
      } catch {
        setError("Could not update saved opportunities. Try again.");
      }
    });
  }
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        aria-pressed={active}
        disabled={pending}
        onClick={toggle}
        className="rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-50"
      >
        {active ? "Saved ✓" : "Save"}
      </button>
      {error && (
        <span role="alert" className="text-sm text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}
