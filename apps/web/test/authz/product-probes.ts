import { randomUUID } from "node:crypto";

import { schema } from "@campus-msot/core/authz/testing";
import {
  createProductAction,
  deleteReviewAction,
  replyReviewAction,
  reportProductAction,
  resolveReportAction,
  restoreProductAction,
  restoreReviewAction,
  saveReviewAction,
  setReviewVisibilityAction,
  voteProductAction,
  deleteProductAction,
  removeProductImageAction,
  setProductVisibilityAction,
  updateProductAction,
  uploadProductImageAction,
} from "@campus-msot/core/products";
import { StorageConfigError } from "@campus-msot/core/storage";

import { probeDeps, type Probe, type ProbeContext } from "./hq-probes";

// Product actions. Each probe seeds a product owned by the viewer (students and a president with a
// student record) or by a student on the admin's campus, so the owner and that campus's president
// are allowed and HQ (view-only) is denied.

const fields = () => ({
  name: `PROBE product ${randomUUID().slice(0, 6)}`,
  tagline: "PROBE tagline",
  description: "PROBE description",
  category: "devtools" as const,
  stage: "beta" as const,
  techTags: ["TypeScript"],
  liveUrl: null,
  repoUrl: null,
  demoUrl: null,
  members: [],
});

function ownerStudentId(ctx: ProbeContext): string {
  const { fixtures } = ctx.fixtures;
  if (ctx.viewer.authenticated && ctx.viewer.student) return ctx.viewer.student.id;
  const owner = ctx.viewer.userId === fixtures.caJ.userId ? fixtures.stuJ1 : fixtures.stuG1;
  return owner.studentId!;
}

/** A student other than the viewer, on campus G (votes, reviews and reports). */
function otherStudentId(ctx: ProbeContext): string {
  const { fixtures } = ctx.fixtures;
  const own = ctx.viewer.authenticated ? ctx.viewer.student?.id : undefined;
  return (own === fixtures.stuG1.studentId ? fixtures.stuG2 : fixtures.stuG1).studentId!;
}

async function seedProduct(
  ctx: ProbeContext,
  owner = ownerStudentId(ctx),
  deletedAt: Date | null = null,
) {
  const [row] = await ctx.tx
    .insert(schema.product)
    .values({
      ...fields(),
      slug: `probe-${randomUUID().slice(0, 8)}`,
      ownerStudentId: owner,
      logoPath: "products/probe/logo.png",
      deletedAt,
    })
    .returning();
  if (!row) throw new Error("Missing probe product");
  return row;
}

/** Reaching storage means the policy allowed the upload; tests run without Supabase. */
async function ignoreStorage<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof StorageConfigError) return null;
    throw error;
  }
}

async function seedReview(
  ctx: ProbeContext,
  productId: string,
  studentId: string,
  deletedAt: Date | null = null,
) {
  const [row] = await ctx.tx
    .insert(schema.productReview)
    .values({ productId, studentId, rating: 4, body: "PROBE review", deletedAt })
    .returning();
  if (!row) throw new Error("Missing probe review");
  return row;
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export const PRODUCT_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "product.create": (ctx) => createProductAction({ fields: fields() }, probeDeps(ctx)),
  "product.update": async (ctx) => {
    const product = await seedProduct(ctx);
    return updateProductAction({ id: product.id, fields: fields() }, probeDeps(ctx));
  },
  "product.visibility": async (ctx) => {
    const product = await seedProduct(ctx);
    return setProductVisibilityAction({ id: product.id, hidden: true }, probeDeps(ctx));
  },
  "product.delete": async (ctx) => {
    const product = await seedProduct(ctx);
    return deleteProductAction({ id: product.id }, probeDeps(ctx));
  },
  "product.restore": async (ctx) => {
    const product = await seedProduct(ctx, ownerStudentId(ctx), new Date());
    return restoreProductAction({ id: product.id }, probeDeps(ctx));
  },
  "product.image_upload": async (ctx) => {
    const product = await seedProduct(ctx);
    return ignoreStorage(() =>
      uploadProductImageAction(
        { id: product.id, kind: "logo", contentType: "image/png", bytes: PNG },
        probeDeps(ctx),
      ),
    );
  },
  "product.image_remove": async (ctx) => {
    const product = await seedProduct(ctx);
    return removeProductImageAction({ id: product.id, screenshotId: null }, probeDeps(ctx));
  },
  "product.vote": async (ctx) => {
    const product = await seedProduct(ctx, otherStudentId(ctx));
    return voteProductAction({ id: product.id, value: 1 }, probeDeps(ctx));
  },
  "product.review_save": async (ctx) => {
    const product = await seedProduct(ctx, otherStudentId(ctx));
    return saveReviewAction({ id: product.id, rating: 5, body: "PROBE" }, probeDeps(ctx));
  },
  "product.review_delete": async (ctx) => {
    const product = await seedProduct(ctx, otherStudentId(ctx));
    const reviewer = ctx.viewer.authenticated ? ctx.viewer.student?.id : undefined;
    const review = await seedReview(
      ctx,
      product.id,
      reviewer ?? ctx.fixtures.fixtures.stuJ1.studentId!,
    );
    return deleteReviewAction({ reviewId: review.id }, probeDeps(ctx));
  },
  "product.review_restore": async (ctx) => {
    const product = await seedProduct(ctx, otherStudentId(ctx));
    const reviewer = ctx.viewer.authenticated ? ctx.viewer.student?.id : undefined;
    const review = await seedReview(
      ctx,
      product.id,
      reviewer ?? ctx.fixtures.fixtures.stuJ1.studentId!,
      new Date(),
    );
    return restoreReviewAction({ reviewId: review.id }, probeDeps(ctx));
  },
  "product.review_reply": async (ctx) => {
    const product = await seedProduct(ctx);
    const review = await seedReview(ctx, product.id, otherStudentId(ctx));
    return replyReviewAction({ reviewId: review.id, reply: "PROBE reply" }, probeDeps(ctx));
  },
  "product.review_visibility": async (ctx) => {
    const product = await seedProduct(ctx);
    const review = await seedReview(ctx, product.id, otherStudentId(ctx));
    return setReviewVisibilityAction({ reviewId: review.id, hidden: true }, probeDeps(ctx));
  },
  "product.report": async (ctx) => {
    const product = await seedProduct(ctx, otherStudentId(ctx));
    return reportProductAction({ id: product.id, reason: "spam", note: null }, probeDeps(ctx));
  },
  "product.report_resolve": async (ctx) => {
    const product = await seedProduct(ctx);
    const [report] = await ctx.tx
      .insert(schema.productReport)
      .values({
        productId: product.id,
        reporterStudentId: otherStudentId(ctx),
        reason: "spam",
      })
      .returning();
    if (!report) throw new Error("Missing probe report");
    return resolveReportAction({ reportId: report.id, resolution: "dismissed" }, probeDeps(ctx));
  },
};
