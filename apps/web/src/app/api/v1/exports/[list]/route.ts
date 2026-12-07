import { handleGetExportCsv } from "@/lib/api-exports";

export function GET(request: Request) {
  return handleGetExportCsv(request);
}
