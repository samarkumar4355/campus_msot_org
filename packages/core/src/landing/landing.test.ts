import { describe, expect, it } from "vitest";

import { isValidLandingLink, landingCardFieldsSchema } from "./input";

export const validLandingCardFields = {
  title: "Public Events",
  description: "Join upcoming Mirai webinars and open coding contests.",
  link: "/events",
  imageUrl: "https://cdn.mirai.test/events-card.png",
  order: 1,
  active: true,
};

describe("landing card validation", () => {
  it("accepts internal paths and https URLs", () => {
    expect(isValidLandingLink("/events")).toBe(true);
    expect(isValidLandingLink("/campuses/ghaziabad?ref=home")).toBe(true);
    expect(isValidLandingLink("https://events.mirai.test/showcase")).toBe(true);
    expect(() => landingCardFieldsSchema.parse(validLandingCardFields)).not.toThrow();
  });

  it("rejects http, protocol-relative, backslash, and javascript links and http image URLs", () => {
    for (const bad of [
      "",
      "http://example.test/page",
      "//evil.example/phish",
      "/\\evil.example",
      "javascript:alert(1)",
      "data:text/html,<script>",
      "relative-without-slash",
    ]) {
      expect(isValidLandingLink(bad), bad).toBe(false);
      expect(() =>
        landingCardFieldsSchema.parse({ ...validLandingCardFields, link: bad }),
      ).toThrow();
    }

    expect(() =>
      landingCardFieldsSchema.parse({
        ...validLandingCardFields,
        imageUrl: "http://cdn.mirai.test/insecure.png",
      }),
    ).toThrow();
  });
});
