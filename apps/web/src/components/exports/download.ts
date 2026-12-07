import { z } from "zod";

const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

type Navigate = (href: string) => void;

export async function requireExportResponse(response: Response, navigate: Navigate): Promise<void> {
  if (response.ok) return;
  const parsed = errorSchema.safeParse(await response.json().catch((): unknown => null));
  if (parsed.success && parsed.data.error.code === "FRESH_AUTH_REQUIRED") {
    const next = `${window.location.pathname}${window.location.search}`;
    navigate(`/reauth?next=${encodeURIComponent(next)}`);
    throw new Error("Confirm your identity, then retry this download.");
  }
  throw new Error(
    parsed.success ? parsed.data.error.message : `Download failed (${response.status}).`,
  );
}

export async function downloadExport(
  href: string,
  navigate: Navigate,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(href, { signal });
  await requireExportResponse(response, navigate);
  const filename =
    response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "export.csv";
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
