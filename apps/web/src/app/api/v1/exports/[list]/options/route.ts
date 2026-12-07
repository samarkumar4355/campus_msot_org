import { handleGetExportOptions } from "@/lib/api-export-pdf";

export function GET(request: Request) {
  return handleGetExportOptions(request);
}
