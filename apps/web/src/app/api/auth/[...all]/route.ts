import { handleAuthRequest } from "@/lib/api-auth";

/**
 * Better Auth mounted at /api/auth/* (P4-AC-1). Equivalent to better-auth's `toNextJsHandler(auth)`,
 * which forwards every method to `auth.handler` (checked in better-auth 1.7.28), but builds the
 * instance lazily on the first request, so `next build` needs no BETTER_AUTH_SECRET.
 * Public sign-up is disabled in the instance (`emailAndPassword.disableSignUp`).
 */
function handler(request: Request): Promise<Response> {
  return handleAuthRequest(request);
}

export { handler as DELETE, handler as GET, handler as PATCH, handler as POST, handler as PUT };
