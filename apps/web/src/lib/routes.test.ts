import { existsSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { ROUTE_MANIFEST } from "@campus-msot/core/authz";

import {
  PUBLIC_ROUTES,
  RESERVED_PRACTICE_ROUTES,
  buildLoginRedirectPath,
  isNoIndexPath,
  isPrivateZonePath,
  isReservedPracticePath,
  zoneHomeForRoles,
} from "./routes";

function collectAppRoutes(rootDir: string, currentDir = rootDir): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    const full = join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectAppRoutes(rootDir, full));
    } else if (entry.name === "page.tsx" || entry.name === "route.ts") {
      const rel = relative(rootDir, full).split(sep).join("/");
      if (!rel.startsWith("dev/")) {
        results.push(rel);
      }
    }
  }
  return results.sort();
}

describe("routes and proxy next sanitizer", () => {
  it("keeps canonical public and reserved practice route constants", () => {
    expect(PUBLIC_ROUTES).toContain("/");
    expect(PUBLIC_ROUTES).toContain("/practice");
    expect(PUBLIC_ROUTES).toContain("/practice/questions");
    expect(PUBLIC_ROUTES).toContain("/practice/roadmaps");
    expect(PUBLIC_ROUTES).toContain("/events");
    expect(RESERVED_PRACTICE_ROUTES).toContain("/ide");
    expect(RESERVED_PRACTICE_ROUTES).toContain("/mock-tests*");
  });

  it("keeps practice preview routes public while redirecting unfinished surfaces", () => {
    expect(isReservedPracticePath("/practice")).toBe(false);
    expect(isReservedPracticePath("/practice/questions")).toBe(false);
    expect(isReservedPracticePath("/practice/roadmaps")).toBe(false);
    expect(isReservedPracticePath("/practice/dsa")).toBe(false);
    expect(isReservedPracticePath("/practice/dsa/arrays-and-strings")).toBe(false);
    expect(isReservedPracticePath("/practice/questions/two-sum")).toBe(false);
    expect(isReservedPracticePath("/ide")).toBe(true);
    expect(isReservedPracticePath("/ide/python")).toBe(true);
    expect(isReservedPracticePath("/mock-tests")).toBe(true);
    expect(isReservedPracticePath("/mock-tests/dsa")).toBe(true);
    expect(isReservedPracticePath("/contests")).toBe(true);
    expect(isReservedPracticePath("/contests/weekly-1")).toBe(true);
    expect(isReservedPracticePath("/learn")).toBe(true);
    expect(isReservedPracticePath("/learn/diagrams/tcp")).toBe(true);
    expect(isReservedPracticePath("/app")).toBe(false);
  });

  it("identifies private zones and noindex paths", () => {
    expect(isPrivateZonePath("/app")).toBe(true);
    expect(isPrivateZonePath("/app/me/settings")).toBe(true);
    expect(isPrivateZonePath("/admin/students")).toBe(true);
    expect(isPrivateZonePath("/hq")).toBe(true);
    expect(isPrivateZonePath("/apple")).toBe(false);

    expect(isNoIndexPath("/app")).toBe(true);
    expect(isNoIndexPath("/api/v1/me")).toBe(true);
    expect(isNoIndexPath("/practice")).toBe(false);
  });

  it("sanitizes proxy next= redirects and prevents open redirects", () => {
    expect(buildLoginRedirectPath("/app")).toBe("/login?next=%2Fapp");
    expect(buildLoginRedirectPath("/admin/students", "?page=2")).toBe(
      "/login?next=%2Fadmin%2Fstudents%3Fpage%3D2",
    );
    expect(buildLoginRedirectPath("//evil.example/phish")).toBe("/login?next=%2F");
    expect(buildLoginRedirectPath("/\\evil.example")).toBe("/login?next=%2F");
    expect(buildLoginRedirectPath("https://evil.example/steal")).toBe("/login?next=%2F");
    expect(buildLoginRedirectPath("/app\r\nSet-Cookie: a=b")).toBe("/login?next=%2F");
  });

  it("maps grants to the post-login zone home", () => {
    expect(zoneHomeForRoles([])).toBe("/app");
    expect(zoneHomeForRoles(["campus_admin"])).toBe("/admin");
    expect(zoneHomeForRoles(["content_editor"])).toBe("/app");
    expect(zoneHomeForRoles(["campus_admin", "super_admin"])).toBe("/hq");
    expect(zoneHomeForRoles(["super_admin"])).toBe("/hq");
  });

  it("keeps ROUTE_MANIFEST synchronized with every non-dev page.tsx and route.ts in apps/web", () => {
    const appDir = join(import.meta.dirname, "..", "app");
    expect(existsSync(appDir)).toBe(true);

    const diskRoutes = collectAppRoutes(appDir);
    const manifestFiles = ROUTE_MANIFEST.map((entry) => entry.appFile)
      .filter((f): f is string => typeof f === "string")
      .sort();

    expect(manifestFiles).toEqual(diskRoutes);
  });
});
