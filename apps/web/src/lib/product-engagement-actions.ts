"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import {
  deleteReviewAction,
  productReportSchema,
  productReviewReplySchema,
  productReviewSaveSchema,
  replyReviewAction,
  reportProductAction,
  resolveReportAction,
  restoreReviewAction,
  saveReviewAction,
  setReviewVisibilityAction,
  voteProductAction,
} from "@campus-msot/core/products";

import type { FormState } from "@/lib/form-state";

import { submitForm } from "@/lib/hq-form";

// Form handlers for votes, reviews and reports. Students act in /app; the owner's campus
// president hides reviews and handles reports in /admin. The core actions decide who may act.

function refresh() {
  revalidatePath("/app/products", "layout");
  revalidatePath("/admin/products", "layout");
  revalidatePath("/hq/products", "layout");
}

const memberPath = (result: { slug: string }, saved?: string, hash = "") =>
  `/app/products/${result.slug}${saved ? `?saved=${saved}` : ""}${hash}`;

const voteForm = z.object({ id: z.uuid(), value: z.enum(["-1", "0", "1"]) });

export async function voteProductFormAction(_prev: FormState, form: FormData): Promise<FormState> {
  return submitForm(
    voteForm,
    form,
    async ({ id, value }) => {
      const result = await voteProductAction(
        { id, value: Number(value) as -1 | 0 | 1 },
        { headers: await headers() },
      );
      refresh();
      return result;
    },
    {
      successPath: (result) => memberPath(result, undefined, "#votes"),
      reauthNext: "/app/products",
    },
  );
}

const reviewForm = z.object({
  id: z.uuid(),
  rating: productReviewSaveSchema.shape.rating,
  body: productReviewSaveSchema.shape.body,
});

export async function saveReviewFormAction(_prev: FormState, form: FormData): Promise<FormState> {
  return submitForm(
    reviewForm,
    form,
    async (input) => {
      const result = await saveReviewAction(input, { headers: await headers() });
      refresh();
      return result;
    },
    {
      successPath: (result) => memberPath(result, "review", "#reviews"),
      reauthNext: "/app/products",
    },
  );
}

const reviewTargetForm = z.object({ reviewId: z.uuid() });

export async function deleteReviewFormAction(_prev: FormState, form: FormData): Promise<FormState> {
  return submitForm(
    reviewTargetForm,
    form,
    async (input) => {
      const result = await deleteReviewAction(input, { headers: await headers() });
      refresh();
      return result;
    },
    {
      // The product page offers Undo for the review named in `undo`.
      successPath: (result) => `${memberPath(result, "review_deleted")}&undo=${result.id}#reviews`,
      reauthNext: "/app/products",
    },
  );
}

export async function restoreReviewFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return submitForm(
    reviewTargetForm,
    form,
    async (input) => {
      const result = await restoreReviewAction(input, { headers: await headers() });
      refresh();
      return result;
    },
    {
      successPath: (result) => memberPath(result, "review_restored", "#reviews"),
      reauthNext: "/app/products",
    },
  );
}

const replyForm = z.object({
  reviewId: z.uuid(),
  reply: productReviewReplySchema.shape.reply,
});

export async function replyReviewFormAction(_prev: FormState, form: FormData): Promise<FormState> {
  return submitForm(
    replyForm,
    form,
    async (input) => {
      const result = await replyReviewAction(input, { headers: await headers() });
      refresh();
      return result;
    },
    {
      successPath: (result) => memberPath(result, "reply", "#reviews"),
      reauthNext: "/app/products",
    },
  );
}

const reportForm = z.object({
  id: z.uuid(),
  reviewId: z.uuid().optional().or(z.literal("")),
  reason: productReportSchema.shape.reason,
  note: z.string().trim().max(500, "Use at most 500 characters.").optional(),
});

export async function reportProductFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return submitForm(
    reportForm,
    form,
    async ({ id, reviewId, reason, note }) => {
      const result = await reportProductAction(
        { id, reviewId: reviewId || null, reason, note: note || null },
        { headers: await headers() },
      );
      refresh();
      return result;
    },
    { successPath: (result) => memberPath(result, "reported"), reauthNext: "/app/products" },
  );
}

const reviewVisibilityForm = z.object({ reviewId: z.uuid(), hidden: z.enum(["true", "false"]) });

export async function reviewVisibilityFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return submitForm(
    reviewVisibilityForm,
    form,
    async ({ reviewId, hidden }) => {
      const result = await setReviewVisibilityAction(
        { reviewId, hidden: hidden === "true" },
        { headers: await headers() },
      );
      refresh();
      return result;
    },
    {
      successPath: (result) => `/admin/products/${result.productId}?saved=review#reviews`,
      reauthNext: "/admin/products",
    },
  );
}

const resolveForm = z.object({ reportId: z.uuid(), resolution: z.enum(["hidden", "dismissed"]) });

export async function resolveReportFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return submitForm(
    resolveForm,
    form,
    async (input) => {
      const result = await resolveReportAction(input, { headers: await headers() });
      refresh();
      return result;
    },
    { successPath: () => "/admin/products?saved=report#reports", reauthNext: "/admin/products" },
  );
}
