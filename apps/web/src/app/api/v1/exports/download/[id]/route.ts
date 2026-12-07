import { handleGetExportDownload } from "@/lib/api-export-pdf";

export function GET(request: Request) {
  return handleGetExportDownload(request);
}
