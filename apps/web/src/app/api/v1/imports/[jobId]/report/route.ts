import { handleGetImportReport } from "@/lib/api-import-report";

export function GET(request: Request) {
  return handleGetImportReport(request);
}
