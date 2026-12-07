"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { z } from "zod";

import { downloadExport, requireExportResponse } from "./download";
import { PdfExport } from "./pdf-export";

import { buttonClasses } from "@/components/ui/button";

const optionsSchema = z.object({
  listKey: z.string(),
  formats: z.tuple([z.literal("csv"), z.literal("pdf")]),
  columns: z.array(z.object({ key: z.string(), header: z.string(), sensitive: z.boolean() })),
});

export interface ExportMenuProps {
  readonly csvHref: string;
  readonly csvLabel?: string;
  readonly defaultColumns?: readonly string[];
}

export function ExportMenu({ csvHref, csvLabel = "Export CSV", defaultColumns }: ExportMenuProps) {
  const router = useRouter();
  const [options, setOptions] = useState<z.output<typeof optionsSchema>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const match = csvHref.match(/^\/api\/v1\/exports\/([^/?]+)\.csv(?:\?(.*))?$/);
  const list = match?.[1] ?? "";
  const query = match?.[2] ?? "";
  useEffect(() => {
    const controller = new AbortController();
    async function load(): Promise<void> {
      try {
        const response = await fetch(`/api/v1/exports/${list}/options${query ? `?${query}` : ""}`, {
          signal: controller.signal,
        });
        await requireExportResponse(response, (href) => router.push(href));
        setOptions(optionsSchema.parse(await response.json()));
        setError("");
      } catch (error: unknown) {
        if (!controller.signal.aborted)
          setError(error instanceof Error ? error.message : "Export options unavailable.");
      }
    }
    if (list) void load();
    return () => controller.abort();
  }, [list, query, router]);
  async function csv(): Promise<void> {
    setBusy(true);
    try {
      await downloadExport(csvHref, (href) => router.push(href));
      setError("");
    } catch (error: unknown) {
      setError(error instanceof Error ? error.message : "CSV download failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      role="group"
      aria-label={`${list} export`}
      data-export-list={list}
      data-export-formats="csv pdf"
      className="flex max-w-full flex-wrap items-start gap-2"
    >
      <a
        href={csvHref}
        download
        aria-disabled={busy}
        className={buttonClasses("secondary", "sm")}
        onClick={(event) => {
          event.preventDefault();
          if (!busy) void csv();
        }}
      >
        {csvLabel}
      </a>
      {options?.listKey === list ? (
        <PdfExport
          key={`${list}:${query}:${options.columns.map((column) => column.key).join(",")}:${defaultColumns?.join(",") ?? "all"}`}
          list={list}
          query={query}
          columns={options.columns}
          defaultColumns={defaultColumns}
        />
      ) : (
        <span role="status" className="text-sm text-text-muted">
          Loading PDF options…
        </span>
      )}
      {error ? (
        <p role="alert" className="basis-full text-sm [overflow-wrap:anywhere]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
