import Link from "next/link";

import type { ProductEngagement } from "@campus-msot/core/products";

import {
  DeleteReviewForm,
  ReplyForm,
  ReportForm,
  RestoreReviewForm,
  ReviewForm,
  ReviewVisibilityForm,
  VoteButtons,
} from "@/components/products/product-engagement-forms";
import { Notice } from "@/components/ui/notice";

const DATE = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

export interface EngagementViewer {
  /** The viewer's student id, when they act as a student. */
  readonly studentId?: string | null;
  /** May vote, review and report (a student who is not the owner or a team member). */
  readonly canEngage?: boolean;
  /** The owner replies to reviews. */
  readonly isOwner?: boolean;
  /** The president of the owner's campus hides reviews. */
  readonly isManager?: boolean;
  /** Link reviewer names to profiles (member zone only). */
  readonly profileHref?: (slug: string) => string;
}

/** Votes, reviews, replies and report buttons for one product. */
export function ProductReviews({
  productId,
  engagement,
  viewer,
  deletedReview,
}: {
  readonly productId: string;
  readonly engagement: ProductEngagement;
  readonly viewer: EngagementViewer;
  /** Set right after the viewer deleted their review: shows Undo where they are looking. */
  readonly deletedReview?: { readonly undoId: string | null };
}) {
  const mine = viewer.studentId
    ? engagement.reviews.find((r) => r.studentId === viewer.studentId)
    : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section id="votes" className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold">Votes</h2>
        {viewer.canEngage ? (
          <VoteButtons
            id={productId}
            myVote={engagement.myVote}
            upVotes={engagement.upVotes}
            downVotes={engagement.downVotes}
          />
        ) : (
          <p className="text-text-muted tabular-nums">
            ▲ {engagement.upVotes} upvotes · ▼ {engagement.downVotes} downvotes
          </p>
        )}
        {viewer.canEngage ? <ReportForm id={productId} label="Report this product" /> : null}
      </section>
      <section id="reviews" className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold tabular-nums">
          Reviews ({engagement.reviews.length})
        </h2>
        {deletedReview ? (
          <Notice>
            <div className="flex flex-wrap items-center gap-3">
              <span>Review deleted.</span>
              {deletedReview.undoId ? <RestoreReviewForm reviewId={deletedReview.undoId} /> : null}
            </div>
          </Notice>
        ) : null}
        {viewer.canEngage ? (
          <div className="rounded-card border border-border-subtle bg-card-bg p-4">
            <h3 className="mb-3 font-semibold">{mine ? "Your review" : "Write a review"}</h3>
            <ReviewForm key={mine?.id ?? "new"} id={productId} review={mine} />
            {mine ? (
              <div className="mt-2">
                <DeleteReviewForm reviewId={mine.id} />
              </div>
            ) : null}
          </div>
        ) : null}
        {engagement.reviews.length ? (
          <ul className="flex flex-col gap-3">
            {engagement.reviews.map((review) => (
              <li
                key={review.id}
                className="flex min-w-0 flex-col gap-2 rounded-card border border-border-subtle p-4"
              >
                <p className="text-sm text-text-muted">
                  <span className="font-medium text-foreground">
                    {viewer.profileHref && review.reviewerSlug ? (
                      <Link className="underline" href={viewer.profileHref(review.reviewerSlug)}>
                        {review.reviewerName}
                      </Link>
                    ) : (
                      review.reviewerName
                    )}
                  </span>{" "}
                  ·{" "}
                  <span aria-label={`${review.rating} out of 5 stars`}>
                    {"★".repeat(review.rating)}
                  </span>{" "}
                  · {DATE.format(review.createdAt)}
                  {review.hidden ? " · Hidden" : ""}
                </p>
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{review.body}</p>
                {review.reply ? (
                  <div className="border-l-2 border-border-subtle pl-3">
                    <p className="text-sm font-medium">Owner&apos;s reply</p>
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{review.reply}</p>
                  </div>
                ) : null}
                {viewer.isOwner ? (
                  <ReplyForm key={review.reply ?? ""} reviewId={review.id} reply={review.reply} />
                ) : null}
                {viewer.isManager ? (
                  <ReviewVisibilityForm reviewId={review.id} hidden={review.hidden} />
                ) : null}
                {viewer.canEngage && review.studentId !== viewer.studentId ? (
                  <ReportForm id={productId} reviewId={review.id} label="Report this review" />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-muted">No reviews yet.</p>
        )}
      </section>
    </div>
  );
}
