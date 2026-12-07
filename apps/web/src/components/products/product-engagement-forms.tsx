"use client";

import { useActionState } from "react";

import { Select, Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { fieldError, initialFormState, submittedValue, type FormState } from "@/lib/form-state";
import {
  deleteReviewFormAction,
  replyReviewFormAction,
  reportProductFormAction,
  resolveReportFormAction,
  reviewVisibilityFormAction,
  saveReviewFormAction,
  voteProductFormAction,
} from "@/lib/product-engagement-actions";

function field(state: FormState, prefix: string, name: string, initial?: string | null) {
  return {
    id: `${prefix}${name}`,
    name,
    error: fieldError(state, name),
    defaultValue: submittedValue(state, name) ?? initial ?? "",
  };
}

const RATING_OPTIONS = [5, 4, 3, 2, 1].map((n) => ({
  value: String(n),
  label: `${n} ${n === 1 ? "star" : "stars"}`,
}));

const REASON_OPTIONS = [
  { value: "spam", label: "Spam" },
  { value: "offensive", label: "Offensive" },
  { value: "fake", label: "Fake or misleading" },
  { value: "other", label: "Other" },
];

/** Upvote / downvote. Clicking your current vote again removes it. */
export function VoteButtons({
  id,
  myVote,
  upVotes,
  downVotes,
}: {
  readonly id: string;
  readonly myVote: -1 | 0 | 1;
  readonly upVotes: number;
  readonly downVotes: number;
}) {
  const [state, formAction] = useActionState(voteProductFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <FormStatusMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <div className="flex gap-2">
        <SubmitButton
          name="value"
          value={myVote === 1 ? "0" : "1"}
          variant={myVote === 1 ? "primary" : "secondary"}
          size="sm"
          aria-pressed={myVote === 1}
        >
          ▲ Upvote ({upVotes})
        </SubmitButton>
        <SubmitButton
          name="value"
          value={myVote === -1 ? "0" : "-1"}
          variant={myVote === -1 ? "primary" : "secondary"}
          size="sm"
          aria-pressed={myVote === -1}
        >
          ▼ Downvote ({downVotes})
        </SubmitButton>
      </div>
    </form>
  );
}

export function ReviewForm({
  id,
  review,
}: {
  readonly id: string;
  readonly review?: { readonly rating: number; readonly body: string };
}) {
  const [state, formAction] = useActionState(saveReviewFormAction, initialFormState);
  const prefix = "review-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <FormStatusMessage
        state={state}
        idPrefix={prefix}
        fieldLabels={{ rating: "Rating", body: "Review" }}
      />
      <input type="hidden" name="id" value={id} />
      <Select
        label="Rating"
        required
        placeholder="Choose a rating"
        options={RATING_OPTIONS}
        {...field(state, prefix, "rating", review ? String(review.rating) : null)}
      />
      <Textarea
        label="Review"
        hint="What worked, what didn't, and who it is for."
        required
        rows={4}
        maxLength={2000}
        {...field(state, prefix, "body", review?.body)}
      />
      <div>
        <SubmitButton loadingText="Saving…">
          {review ? "Update review" : "Post review"}
        </SubmitButton>
      </div>
    </form>
  );
}

export function DeleteReviewForm({ reviewId }: { readonly reviewId: string }) {
  const [state, formAction] = useActionState(deleteReviewFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-1">
      <FormStatusMessage state={state} />
      <input type="hidden" name="reviewId" value={reviewId} />
      <div>
        <SubmitButton variant="ghost" size="sm" loadingText="Deleting…">
          Delete my review
        </SubmitButton>
      </div>
    </form>
  );
}

export function ReplyForm({
  reviewId,
  reply,
}: {
  readonly reviewId: string;
  readonly reply: string | null;
}) {
  const [state, formAction] = useActionState(replyReviewFormAction, initialFormState);
  const prefix = `reply-${reviewId}-`;
  return (
    <form action={formAction} noValidate className="flex flex-col gap-2">
      <FormStatusMessage state={state} idPrefix={prefix} fieldLabels={{ reply: "Reply" }} />
      <input type="hidden" name="reviewId" value={reviewId} />
      <Textarea
        label={reply ? "Edit your reply" : "Reply as the owner"}
        required
        rows={2}
        maxLength={2000}
        {...field(state, prefix, "reply", reply)}
      />
      <div>
        <SubmitButton variant="secondary" size="sm" loadingText="Saving…">
          {reply ? "Update reply" : "Reply"}
        </SubmitButton>
      </div>
    </form>
  );
}

/** Report a product (no review id) or one review, to the owner's campus president. */
export function ReportForm({
  id,
  reviewId,
  label,
}: {
  readonly id: string;
  readonly reviewId?: string;
  readonly label: string;
}) {
  const [state, formAction] = useActionState(reportProductFormAction, initialFormState);
  const prefix = `report-${reviewId ?? id}-`;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-text-muted underline">{label}</summary>
      <form action={formAction} noValidate className="mt-2 flex flex-col gap-2">
        <FormStatusMessage
          state={state}
          idPrefix={prefix}
          fieldLabels={{ reason: "Reason", note: "Note" }}
        />
        <input type="hidden" name="id" value={id} />
        {reviewId ? <input type="hidden" name="reviewId" value={reviewId} /> : null}
        <Select
          label="Reason"
          required
          placeholder="Choose a reason"
          options={REASON_OPTIONS}
          {...field(state, prefix, "reason")}
        />
        <Textarea
          label="Note"
          hint="Optional. What should the campus president look at?"
          rows={2}
          maxLength={500}
          {...field(state, prefix, "note")}
        />
        <div>
          <SubmitButton variant="secondary" size="sm" loadingText="Sending…">
            Send report
          </SubmitButton>
        </div>
      </form>
    </details>
  );
}

export function ReviewVisibilityForm({
  reviewId,
  hidden,
}: {
  readonly reviewId: string;
  readonly hidden: boolean;
}) {
  const [state, formAction] = useActionState(reviewVisibilityFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-1">
      <FormStatusMessage state={state} />
      <input type="hidden" name="reviewId" value={reviewId} />
      <input type="hidden" name="hidden" value={hidden ? "false" : "true"} />
      <div>
        <SubmitButton variant="secondary" size="sm" loadingText="Saving…">
          {hidden ? "Show review" : "Hide review"}
        </SubmitButton>
      </div>
    </form>
  );
}

export function ResolveReportForm({
  reportId,
  targetLabel,
}: {
  readonly reportId: string;
  readonly targetLabel: string;
}) {
  const [state, formAction] = useActionState(resolveReportFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-1">
      <FormStatusMessage state={state} />
      <input type="hidden" name="reportId" value={reportId} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton name="resolution" value="hidden" variant="danger" size="sm">
          Hide {targetLabel}
        </SubmitButton>
        <SubmitButton name="resolution" value="dismissed" variant="secondary" size="sm">
          Dismiss
        </SubmitButton>
      </div>
    </form>
  );
}
