import { z } from "zod";

import {
  can,
  ForbiddenError,
  routeHandler,
  UnauthenticatedError,
  type AuthenticatedViewer,
} from "@campus-msot/core/authz";
import { finishGithubOauth, GITHUB_STATE_COOKIE } from "@campus-msot/core/github";

const querySchema = z.record(z.string(), z.string());
export const handleGithubCallback = routeHandler<typeof querySchema, AuthenticatedViewer, Response>(
  {
    key: "api.github.callback",
    module: "profile",
    policy: (viewer) => {
      if (!viewer.authenticated) throw new UnauthenticatedError();
      const decision = can(viewer, "handles:update_own");
      if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
      return viewer;
    },
  },
  querySchema,
  async ({ request, policy, tx }) => {
    const query = new URL(request.url).searchParams;
    const cookie =
      (request.headers.get("cookie") ?? "")
        .split(";")
        .map((v) => v.trim())
        .find((v) => v.startsWith(`${GITHUB_STATE_COOKIE}=`))
        ?.slice(GITHUB_STATE_COOKIE.length + 1) ?? "";
    let path = "/app/me/profile?github=failed";
    try {
      const code = query.get("code");
      if (!code || code.length > 1024 || query.has("error")) throw new Error("oauth_failed");
      const result = await finishGithubOauth(policy, query.get("state") ?? "", cookie, code, {
        db: tx,
      });
      path = `${result.returnPath}?github=${result.outcome.status}`;
    } catch {
      /* The student sees a bounded message; provider credentials never reach logs. */
    }
    return new Response(null, {
      status: 303,
      headers: {
        location: new URL(path, process.env.APP_BASE_URL ?? "http://localhost:3000").href,
        "set-cookie": `${GITHUB_STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
      },
    });
  },
);
