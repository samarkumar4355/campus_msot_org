"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { requireExportResponse } from "./download";

import { Button } from "@/components/ui/button";

export function OwnDataDownload() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function download(format: "json" | "csv"): Promise<void> {
    setBusy(true);
    try {
      const response = await fetch("/api/v1/me/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format }),
      });
      await requireExportResponse(response, (href) => router.push(href));
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `my-data.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
      setMessage("Your data was downloaded.");
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : "Download failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-labelledby="own-data-heading" className="flex flex-col gap-3">
      <h2 id="own-data-heading" className="text-xl font-semibold">
        Download my data
      </h2>
      <p className="text-sm text-text-muted">
        Your profile, links, work, metrics, readiness and academic records. You can download JSON or
        CSV up to three times per IST day. Recent identity confirmation is required.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => void download("json")}
        >
          Download JSON
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => void download("csv")}
        >
          Download CSV
        </Button>
      </div>
      <p role="status" className="text-sm">
        {message}
      </p>
    </section>
  );
}
