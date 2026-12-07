import { expect, test } from "@playwright/test";

test("legacy routes return permanent local redirects and preserve private boundaries", async ({
  request,
  baseURL,
}) => {
  const mappings: ReadonlyArray<readonly [string, string]> = [
    ["/ghaziabad", "/campuses/ghaziabad"],
    ["/ghaziabad/leaderboard/codeforces", "/app/programming/codeforces"],
    ["/leaderboard", "/app/programming/leetcode"],
    ["/ghaziabad/clubs/demo-club", "/app/clubs/demo-club"],
    ["/opportunities", "/app/opportunities"],
    ["/hackathons", "/app/opportunities/hackathons"],
    ["/profile/demo-student", "/app/students/demo-student"],
    ["/register", "/activate"],
    ["/admin/campuses", "/hq/campuses"],
    ["/admin/settings", "/hq/settings"],
  ];
  for (const [source, destination] of mappings) {
    const result = await request.get(`${source}?source=DEMO`, { maxRedirects: 0 });
    expect(result.status(), source).toBe(308);
    expect(new URL(result.headers().location!, baseURL).href).toBe(
      `${baseURL}${destination}?source=DEMO`,
    );
    if (destination.startsWith("/app/") || destination.startsWith("/hq/")) {
      const target = await request.get(destination, { maxRedirects: 0 });
      expect(target.status()).toBe(307);
      expect(target.headers().location).toContain("/login?next=");
      expect(target.headers()["x-robots-tag"]).toContain("noindex");
    }
  }
  const communities = await request.get("/communities", { maxRedirects: 0 });
  expect(communities.status()).toBe(308);
  expect(new URL(communities.headers().location!, baseURL).href).toBe(
    `${baseURL}/practice/roadmaps`,
  );
  const practice = await request.get("/practice/roadmaps", { maxRedirects: 0 });
  expect(practice.status()).toBe(307);
  expect(new URL(practice.headers().location!, baseURL).href).toBe(`${baseURL}/practice`);
  // Both community blogs and president blogs are live (public list); unknown posts 404.
  expect((await request.get("/blogs")).status()).toBe(200);
  expect((await request.get("/blogs/no-such-post")).status()).toBe(404);
  expect((await request.get("/campus-blogs")).status()).toBe(200);
  expect((await request.get("/campus-blogs/no-such-post")).status()).toBe(404);
  for (const path of ["/blogs-old"]) {
    const response = await request.get(path);
    expect(response.status()).toBe(410);
    expect(response.headers()["x-robots-tag"]).toContain("noindex");
  }
});

test("readiness is a minimal no-store database probe with a server-generated request ID", async ({
  request,
}) => {
  const response = await request.get("/api/ready", {
    headers: { "x-request-id": "DEMO-private@example.test" },
  });
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: "ready" });
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(response.headers()["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  expect(response.headers()["x-robots-tag"]).toContain("noindex");
});
