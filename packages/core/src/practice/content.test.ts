import { describe, expect, it } from "vitest";

import { getPracticeContentPublishDecision } from "./content.js";

describe("getPracticeContentPublishDecision", () => {
  it("keeps content ineligible until the owner records rights approval", () => {
    const decision = getPracticeContentPublishDecision({
      status: "in_review",
      licence: "original",
      sourceNote: "Authored for Campus MSOT",
      ownerReviewedAt: null,
      ownerReviewedBy: null,
    });

    expect(decision).toEqual({ allowed: false, reason: "owner_review_required" });
  });

  it("rejects an invalid owner-review timestamp", () => {
    const decision = getPracticeContentPublishDecision({
      status: "in_review",
      licence: "original",
      sourceNote: "Authored for Campus MSOT",
      ownerReviewedAt: new Date("invalid"),
      ownerReviewedBy: "owner-1",
    });

    expect(decision).toEqual({ allowed: false, reason: "owner_review_required" });
  });

  it("requires complete rights metadata before allowing publication", () => {
    const decision = getPracticeContentPublishDecision({
      status: "in_review",
      licence: "original",
      sourceNote: " ",
      ownerReviewedAt: new Date("2026-12-07T10:00:00Z"),
      ownerReviewedBy: "owner-1",
    });

    expect(decision).toEqual({ allowed: false, reason: "rights_metadata_required" });
  });

  it("allows publication only for reviewed content with rights metadata", () => {
    const decision = getPracticeContentPublishDecision({
      status: "in_review",
      licence: "original",
      sourceNote: "Authored for Campus MSOT",
      ownerReviewedAt: new Date("2026-12-07T10:00:00Z"),
      ownerReviewedBy: "owner-1",
    });

    expect(decision).toEqual({ allowed: true });
  });

  it("does not publish drafts even when their rights have been reviewed", () => {
    const decision = getPracticeContentPublishDecision({
      status: "draft",
      licence: "original",
      sourceNote: "Authored for Campus MSOT",
      ownerReviewedAt: new Date("2026-12-07T10:00:00Z"),
      ownerReviewedBy: "owner-1",
    });

    expect(decision).toEqual({ allowed: false, reason: "review_required" });
  });
});
