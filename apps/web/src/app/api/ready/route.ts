import { handleReadiness } from "@/lib/api-ready";

export async function GET(request: Request): Promise<Response> {
  return handleReadiness(request);
}
