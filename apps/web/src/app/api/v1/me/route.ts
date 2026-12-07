import { handleGetMe } from "@/lib/api-me";

export function GET(request: Request) {
  return handleGetMe(request);
}
