export type PracticeContentStatus = "draft" | "in_review" | "published";

export type PracticeContentLicence = "original" | "cc-by" | "licensed" | "other";

export interface PracticeContentPublicationReview {
  readonly status: PracticeContentStatus;
  readonly licence: PracticeContentLicence | null;
  readonly sourceNote: string | null;
  readonly ownerReviewedAt: Date | null;
  readonly ownerReviewedBy: string | null;
}

export type PracticeContentPublishDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly reason: "review_required" | "rights_metadata_required" | "owner_review_required";
    };

/** Returns whether content has both entered review and received explicit owner rights approval. */
export function getPracticeContentPublishDecision(
  content: PracticeContentPublicationReview,
): PracticeContentPublishDecision {
  if (content.status !== "in_review") {
    return { allowed: false, reason: "review_required" };
  }

  if (!content.licence || !content.sourceNote?.trim()) {
    return { allowed: false, reason: "rights_metadata_required" };
  }

  if (
    !content.ownerReviewedAt ||
    !Number.isFinite(content.ownerReviewedAt.getTime()) ||
    !content.ownerReviewedBy?.trim()
  ) {
    return { allowed: false, reason: "owner_review_required" };
  }

  return { allowed: true };
}
