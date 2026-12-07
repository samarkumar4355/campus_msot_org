"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { joinClub, leaveClub } from "@/lib/club-actions";

export interface ClubMembershipButtonProps {
  readonly clubId: string;
  readonly isMember: boolean;
}

export function ClubMembershipButton({ clubId, isMember }: ClubMembershipButtonProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      const res = isMember ? await leaveClub({ clubId }) : await joinClub({ clubId });
      if (!res.ok) {
        setError(res.message ?? "Could not update club membership.");
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void toggle()}
        className={
          isMember
            ? "rounded-control border border-border-strong px-3 py-1.5 text-sm font-medium hover:bg-surface-sunken disabled:opacity-50"
            : "rounded-control bg-primary-solid px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-solid-hover disabled:opacity-50"
        }
      >
        {isMember ? "Leave club" : "Join club"}
      </button>
      {error ? (
        <p className="text-xs text-danger-text" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
