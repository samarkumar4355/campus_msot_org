import { describe, expect, it } from "vitest";

import { eventFieldsSchema, projectPublicEvent } from "./index";

export const validEventFields = {
  slug: "spring-systems-webinar",
  title: "Spring Systems Webinar",
  descriptionMd: "Deep dive into distributed caches and consensus.",
  posterUrl: "https://cdn.mirai.test/poster.png",
  registrationUrl: "https://events.mirai.test/register",
  startsAt: new Date("2027-02-10T10:00:00.000Z"),
  endsAt: new Date("2027-02-10T11:30:00.000Z"),
  category: "webinar" as const,
  visibility: "public" as const,
  speakerName: "Dr. Ananya Rao",
  speakerConsent: true,
};

describe("event input validation", () => {
  it("accepts valid HTTPS URLs, valid slug, and endsAt >= startsAt", () => {
    const parsed = eventFieldsSchema.parse({
      ...validEventFields,
      slug: "Spring-Systems-2027",
      endsAt: validEventFields.startsAt,
    });
    expect(parsed.slug).toBe("spring-systems-2027");
    expect(parsed.speakerConsent).toBe(true);
  });

  it("rejects non-HTTPS registrationUrl and posterUrl", () => {
    expect(() =>
      eventFieldsSchema.parse({
        ...validEventFields,
        registrationUrl: "http://events.mirai.test/register",
      }),
    ).toThrow();
    expect(() =>
      eventFieldsSchema.parse({
        ...validEventFields,
        registrationUrl: "javascript:alert(1)",
      }),
    ).toThrow();
    expect(() =>
      eventFieldsSchema.parse({
        ...validEventFields,
        posterUrl: "http://cdn.mirai.test/poster.png",
      }),
    ).toThrow();
  });

  it("rejects endsAt earlier than startsAt", () => {
    expect(() =>
      eventFieldsSchema.parse({
        ...validEventFields,
        startsAt: new Date("2027-02-10T12:00:00.000Z"),
        endsAt: new Date("2027-02-10T11:00:00.000Z"),
      }),
    ).toThrow(/End time/);
  });

  it("rejects malformed slugs", () => {
    expect(() => eventFieldsSchema.parse({ ...validEventFields, slug: "bad slug!" })).toThrow();
    expect(() => eventFieldsSchema.parse({ ...validEventFields, slug: "a" })).toThrow();
  });
});

describe("projectPublicEvent", () => {
  const baseRow = {
    id: "00000000-0000-4000-8000-000000000001",
    campusId: "00000000-0000-4000-8000-000000000002",
    clubId: null,
    slug: "public-webinar",
    title: "Public Webinar",
    descriptionMd: "Open session",
    posterUrl: "https://cdn.mirai.test/poster.png",
    registrationUrl: "https://events.mirai.test/register",
    startsAt: new Date("2027-02-10T10:00:00.000Z"),
    endsAt: new Date("2027-02-10T11:30:00.000Z"),
    category: "webinar" as const,
    visibility: "public" as const,
    speakerName: "Dr. Ananya Rao",
    speakerConsent: true,
    createdBy: "00000000-0000-4000-8000-000000000003",
    updatedBy: "00000000-0000-4000-8000-000000000003",
    createdAt: new Date("2027-01-01T00:00:00.000Z"),
    updatedAt: new Date("2027-01-01T00:00:00.000Z"),
  };

  it("returns null for members-only events", () => {
    expect(projectPublicEvent({ ...baseRow, visibility: "members" })).toBeNull();
  });

  it("omits speakerName when speakerConsent is false", () => {
    const projected = projectPublicEvent({ ...baseRow, speakerConsent: false });
    expect(projected).not.toBeNull();
    expect(projected?.speakerName).toBeNull();
  });

  it("projects only public fields with speakerName when consent is true and strips internals", () => {
    const projected = projectPublicEvent(baseRow);
    expect(projected).toEqual({
      slug: "public-webinar",
      title: "Public Webinar",
      descriptionMd: "Open session",
      posterUrl: "https://cdn.mirai.test/poster.png",
      registrationUrl: "https://events.mirai.test/register",
      startsAt: baseRow.startsAt,
      endsAt: baseRow.endsAt,
      category: "webinar",
      speakerName: "Dr. Ananya Rao",
    });
    expect(projected).not.toHaveProperty("id");
    expect(projected).not.toHaveProperty("campusId");
    expect(projected).not.toHaveProperty("clubId");
    expect(projected).not.toHaveProperty("speakerConsent");
    expect(projected).not.toHaveProperty("createdBy");
    expect(projected).not.toHaveProperty("updatedBy");
  });
});
