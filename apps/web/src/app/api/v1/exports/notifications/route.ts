import { handleGetExportNotices } from "@/lib/api-export-pdf";

export function GET(request: Request) {
  return handleGetExportNotices(request);
}
