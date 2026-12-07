"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";

import { downloadExport, requireExportResponse } from "./download";

import { Button, buttonClasses } from "@/components/ui/button";

const jobSchema = z.object({
  id: z.uuid(),
  statusUrl: z.string().startsWith("/api/v1/exports/status/"),
  downloadUrl: z.string().startsWith("/api/v1/exports/download/"),
  mode: z.enum(["prompt", "queued"]),
});
const statusSchema = z.object({
  status: z.enum(["queued", "running", "ready", "failed", "expired"]),
});
const noticeSchema = z.object({
  notices: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      href: z.string().regex(/^\/api\/v1\/exports\/download\/[a-f0-9-]{36}$/),
    }),
  ),
});

export interface PdfExportProps {
  list: string;
  query: string;
  columns: readonly { key: string; header: string }[];
  defaultColumns?: readonly string[];
}

export function PdfExport({ list, query, columns, defaultColumns }: PdfExportProps) {
  const router = useRouter();
  const [selected, setSelected] = useState<readonly string[]>(
    columns
      .filter((column) => !defaultColumns || defaultColumns.includes(column.key))
      .map((column) => column.key),
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [download, setDownload] = useState<string>();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function start(): Promise<void> {
    controller.current?.abort();
    const active = new AbortController();
    controller.current = active;
    setBusy(true);
    setDownload(undefined);
    setMessage("Preparing PDF…");
    try {
      const response = await fetch(
        `/api/v1/exports/${encodeURIComponent(list)}/pdf${query ? `?${query}` : ""}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ columns: selected }),
          signal: active.signal,
        },
      );
      await requireExportResponse(response, (href) => router.push(href));
      const job = jobSchema.parse(await response.json());
      setMessage(
        job.mode === "queued"
          ? "Large export queued. A notification will appear when it is ready; you may leave this page."
          : "Generating PDF…",
      );
      for (;;) {
        await new Promise<void>((resolve, reject) => {
          const aborted = () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          };
          const timer = setTimeout(() => {
            active.signal.removeEventListener("abort", aborted);
            resolve();
          }, 1_000);
          active.signal.addEventListener("abort", aborted, { once: true });
        });
        const polled = await fetch(job.statusUrl, { signal: active.signal });
        if (!polled.ok)
          throw new Error("This export is unavailable or has expired. Request a new PDF.");
        const status = statusSchema.parse(await polled.json());
        if (status.status === "failed" || status.status === "expired")
          throw new Error("PDF generation failed or expired. Request a new PDF.");
        if (status.status === "ready") {
          setDownload(job.downloadUrl);
          setMessage("PDF ready. Available for 24 hours from your request.");
          await downloadExport(job.downloadUrl, (href) => router.push(href), active.signal);
          break;
        }
      }
    } catch (error: unknown) {
      if (!active.signal.aborted)
        setMessage(error instanceof Error ? error.message : "PDF generation failed.");
    } finally {
      if (!active.signal.aborted) setBusy(false);
    }
  }

  return (
    <div className="flex max-w-full flex-wrap items-start gap-2">
      <details className="max-w-full rounded-control border border-border-subtle p-2 text-sm">
        <summary>PDF columns</summary>
        <fieldset className="flex max-w-64 flex-col gap-2 p-2" disabled={busy}>
          <legend className="sr-only">Select PDF columns</legend>
          {columns.map((column) => (
            <label key={column.key} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={selected.includes(column.key)}
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? [...selected, column.key]
                      : selected.filter((key) => key !== column.key),
                  )
                }
              />
              {column.header}
            </label>
          ))}
        </fieldset>
      </details>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={busy || selected.length === 0}
        onClick={() => void start()}
      >
        Export PDF
      </Button>
      {download ? (
        <a
          href={download}
          download
          onClick={(event) => {
            event.preventDefault();
            void downloadExport(download, (href) => router.push(href)).catch((error: unknown) =>
              setMessage(error instanceof Error ? error.message : "Download failed."),
            );
          }}
          className={buttonClasses("secondary", "sm")}
        >
          Download PDF
        </a>
      ) : null}
      <p role="status" className="basis-full text-sm [overflow-wrap:anywhere]">
        {message}
      </p>
    </div>
  );
}

export function ExportNotifications() {
  const router = useRouter();
  const [notices, setNotices] = useState<z.output<typeof noticeSchema>["notices"]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function refresh(): Promise<void> {
      try {
        const response = await fetch("/api/v1/exports/notifications", {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Export notifications unavailable.");
        setNotices(noticeSchema.parse(await response.json()).notices);
        setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, []);
  return (
    <aside aria-label="Export notifications" className="min-w-0" aria-live="polite">
      {error ? (
        <p className="text-sm text-text-muted">Export notifications are temporarily unavailable.</p>
      ) : null}
      {notices.map((notice) => (
        <p key={notice.id} className="mb-3 rounded-control border border-border-subtle p-3 text-sm">
          <a
            href={notice.href}
            download
            onClick={(event) => {
              event.preventDefault();
              void downloadExport(notice.href, (href) => router.push(href)).catch(() =>
                setError(true),
              );
            }}
            className="text-accent-text underline"
          >
            {notice.title} — download
          </a>
        </p>
      ))}
    </aside>
  );
}
