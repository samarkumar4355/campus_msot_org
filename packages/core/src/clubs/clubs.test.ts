import { describe, expect, it } from "vitest";

import { clubFieldsSchema } from "./input";

export const validClubFields = {
  slug: "robotics-guild",
  name: "Robotics Guild (DEMO)",
  category: "technical" as const,
  description: "Autonomous systems and hardware prototyping club.",
  logoUrl: "https://cdn.mirai.test/robotics.png",
  leadStudentId: null,
  mentors: [{ name: "Prof. Rao", role: "Faculty Mentor" }],
};

describe("club input validation", () => {
  it("normalizes valid slugs and accepts optional HTTPS logoUrl", () => {
    const parsed = clubFieldsSchema.parse({ ...validClubFields, slug: "Robotics-Guild" });
    expect(parsed.slug).toBe("robotics-guild");
  });

  it("rejects non-HTTPS logoUrl and malformed slugs", () => {
    expect(() =>
      clubFieldsSchema.parse({ ...validClubFields, logoUrl: "http://cdn.mirai.test/logo.png" }),
    ).toThrow();
    expect(() => clubFieldsSchema.parse({ ...validClubFields, slug: "bad slug" })).toThrow();
  });
});
