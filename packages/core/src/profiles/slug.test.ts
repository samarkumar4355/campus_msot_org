import { describe, expect, it } from "vitest";

import { buildProfileSlugBase, generateProfileSlug, PROFILE_SLUG_PATTERN } from "./slug";

describe("profile slug generation (Prompt 20.3)", () => {
  it("builds firstname-lastname bases without roll numbers or emails", () => {
    expect(buildProfileSlugBase("Aarav Sharma")).toBe("aarav-sharma");
    expect(buildProfileSlugBase("Riya Kumari Verma")).toBe("riya-verma");
    expect(buildProfileSlugBase("DEMO Student 001")).toBe("demo-student");
    expect(buildProfileSlugBase("Prince")).toBe("prince");
    expect(buildProfileSlugBase("   ")).toBe("student");
  });

  it("generates random firstname-lastname-<4 chars> slugs matching DB constraint", () => {
    const slugA = generateProfileSlug("Aarav Sharma");
    const slugB = generateProfileSlug("Aarav Sharma");
    expect(slugA).toMatch(/^aarav-sharma-[a-z0-9]{4}$/);
    expect(slugA).toMatch(PROFILE_SLUG_PATTERN);
    expect(slugB).toMatch(PROFILE_SLUG_PATTERN);
  });
});
