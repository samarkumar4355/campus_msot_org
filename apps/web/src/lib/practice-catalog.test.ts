import { describe, expect, it } from "vitest";

import { getPracticeTopic, getPracticeTrack } from "./practice-catalog";

describe("practice catalog", () => {
  it("finds a track by its route slug", () => {
    expect(getPracticeTrack("system-design")?.title).toBe("System Design");
  });

  it("returns no track for an unknown slug", () => {
    expect(getPracticeTrack("not-a-track")).toBeUndefined();
  });

  it("finds a topic only within its category", () => {
    expect(getPracticeTopic("dsa", "arrays-and-strings")?.topic.title).toBe("Arrays and strings");
    expect(getPracticeTopic("web", "arrays-and-strings")).toBeUndefined();
    expect(getPracticeTopic("dsa", "not-a-topic")).toBeUndefined();
  });
});
