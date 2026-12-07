import { handlePostExportPdf } from "@/lib/api-export-pdf";

export function POST(request: Request) {
  return handlePostExportPdf(request);
}
