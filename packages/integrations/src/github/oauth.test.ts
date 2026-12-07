import { describe, expect, it } from "vitest";
import { z } from "zod";

import { exchangeGithubCode } from "./client";

const config = {
  clientId: "DEMO-client",
  clientSecret: "DEMO-secret",
  callbackUrl: "https://example.test/callback",
};
describe("GitHub no-scope OAuth", () => {
  it("exchanges the code server-side and returns only the numeric identity", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const identity = await exchangeGithubCode(config, "DEMO-code", "DEMO-verifier", {
      fetch: (input, init) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        calls.push({ url, init });
        return Promise.resolve(
          new Response(
            JSON.stringify(
              url.includes("access_token")
                ? { access_token: "DEMO-ephemeral-token", scope: "", token_type: "bearer" }
                : { id: 123, login: "DemoStudent", private_field: "ignored" },
            ),
          ),
        );
      },
    });
    expect(identity).toEqual({ id: "123", login: "DemoStudent" });
    expect(calls[0]?.init?.method).toBe("POST");
    expect(JSON.parse(z.string().parse(calls[0]?.init?.body))).toMatchObject({
      code: "DEMO-code",
      code_verifier: "DEMO-verifier",
    });
    expect(calls[1]?.url).toBe("https://api.github.com/user");
    expect(new Headers(calls[1]?.init?.headers).get("authorization")).toBe(
      "Bearer DEMO-ephemeral-token",
    );
    expect(JSON.stringify(identity)).not.toContain("token");
  });
  it.each(["repo", "read:user", "user:email"])("rejects inherited scope %s", async (scope) => {
    let calls = 0;
    await expect(
      exchangeGithubCode(config, "code", "verifier", {
        fetch: () => {
          calls++;
          return Promise.resolve(
            new Response(
              JSON.stringify({ access_token: "DEMO-token", scope, token_type: "bearer" }),
            ),
          );
        },
      }),
    ).rejects.toMatchObject({ code: "oauth_failed" });
    expect(calls).toBe(1);
  });
  it("does not leak a token or provider response in errors", async () => {
    await expect(
      exchangeGithubCode(config, "code", "verifier", {
        fetch: () => Promise.resolve(new Response("DEMO-secret-token", { status: 500 })),
      }),
    ).rejects.toThrow(/^oauth_failed$/);
  });
});
