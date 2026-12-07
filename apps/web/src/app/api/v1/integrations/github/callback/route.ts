import { handleGithubCallback } from "@/lib/github-callback";

export async function GET(request: Request): Promise<Response> {
  return handleGithubCallback(request);
}
