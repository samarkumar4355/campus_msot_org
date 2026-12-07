import { getAuth, type Auth } from "@campus-msot/core/auth";
import { requestIdFor, withLogContext } from "@campus-msot/core/log";

function pick(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([key]) => keys.includes(key)));
}

export async function handleAuthRequest(
  request: Request,
  auth: Auth = getAuth(),
): Promise<Response> {
  const response = await withLogContext(requestIdFor(request.headers.get("x-request-id")), () =>
    auth.handler(request),
  );
  if (
    request.method !== "GET" ||
    !new URL(request.url).pathname.endsWith("/get-session") ||
    !response.ok
  )
    return response;
  const value: unknown = await response.json();
  if (value === null) return Response.json(null, { headers: response.headers });
  const payload = pick(value, ["user", "session"]);
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("cache-control", "private, no-store");
  return Response.json(
    {
      user: pick(payload.user, [
        "id",
        "name",
        "email",
        "emailVerified",
        "image",
        "createdAt",
        "updatedAt",
        "status",
        "twoFactorEnabled",
      ]),
      session: pick(payload.session, [
        "id",
        "userId",
        "expiresAt",
        "createdAt",
        "updatedAt",
        "lastActiveAt",
        "reauthAt",
      ]),
    },
    { status: response.status, headers },
  );
}
