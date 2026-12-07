import { describe, expect, it } from "vitest";

import { ROUTE_MANIFEST } from "@campus-msot/core/authz";

import { legacyDestination } from "./legacy-routes";

describe("legacy routing", () => {
  it("preserves every current route and avoids redirecting obsolete admin paths to missing targets", () => {
    for (const route of ROUTE_MANIFEST)
      expect(legacyDestination(route.samplePath), route.key).toBeNull();
    expect(legacyDestination("/admin/settings/obsolete")).toBeNull();
  });
  it.each([
    ["/demo-campus", "/campuses/demo-campus"],
    ["/demo-campus/leaderboard/codeforces", "/app/programming/codeforces"],
    ["/leaderboard", "/app/programming/leetcode"],
    ["/demo-campus/clubs/demo-club", "/app/clubs/demo-club"],
    ["/opportunities", "/app/opportunities"],
    ["/hackathons", "/app/opportunities/hackathons"],
    ["/profile/demo-member", "/app/students/demo-member"],
    ["/communities", "/practice/roadmaps"],
    ["/register", "/activate"],
    ["/admin/academics", "/hq/academics"],
    ["/admin/settings", "/hq/settings"],
  ])("maps %s to %s", (input, expected) => expect(legacyDestination(input)).toBe(expected));

  it.each([
    "/",
    "/app",
    "/admin",
    "/admin/students",
    "/admin/reports",
    "/admin/readiness/config",
    "/hq",
    "/api/ready",
    "/login",
    "/practice/roadmaps",
    "/learn-anything",
    "/mock-tests-old",
    "/demo/leaderboard/invalid",
    "/profile/%2f%2fevil.test",
    "/favicon.ico",
  ])("preserves current or invalid route %s", (input) =>
    expect(legacyDestination(input)).toBeNull(),
  );
});
