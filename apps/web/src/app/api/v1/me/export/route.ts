import { handlePostOwnExport } from "@/lib/api-own-export";

export function POST(request: Request) {
  return handlePostOwnExport(request);
}
