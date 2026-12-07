import Link from "next/link";
import { notFound } from "next/navigation";

import { NotFoundError, scopeFor } from "@campus-msot/core/authz";
import {
  canEngage,
  getProductBySlug,
  getProductEngagement,
  productAccess,
} from "@campus-msot/core/products";

import type { Metadata } from "next";

import { ProductReviews } from "@/components/products/product-reviews";
import { ProductDetailView } from "@/components/products/product-views";
import { PermissionDenied } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { productDetailImageUrls, undoTarget } from "@/lib/products-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = { title: "Product", robots: { index: false, follow: false } };

const SAVED: Readonly<Record<string, string>> = {
  updated: "Product saved.",
  review: "Review saved.",
  review_restored: "Review restored.",
  restored: "Product restored.",
  reply: "Reply saved.",
  reported: "Thanks. The campus president will look at your report.",
};

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ saved?: string; undo?: string }>;
}) {
  const { slug } = await params;
  const access = await checkMemberZoneAccess(`/app/products/${slug}`);
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const scope = await scopeFor(access.data.viewer, "products", "read", { studentContext: true });
  const product = await getProductBySlug(scope, slug).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const [imageUrls, engagement] = await Promise.all([
    productDetailImageUrls(product),
    getProductEngagement(scope, product),
  ]);
  const { isOwner } = productAccess(access.data.viewer, scope, product);
  const query = await searchParams;
  const saved = SAVED[query.saved ?? ""];
  const reviewDeleted = query.saved === "review_deleted";
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap justify-between gap-3">
        <Link className="text-accent-text underline" href="/app/products">
          Back to Products
        </Link>
        {isOwner ? (
          <Link className="text-accent-text underline" href={`/app/products/${product.slug}/edit`}>
            Edit product
          </Link>
        ) : null}
      </div>
      {saved ? <Notice>{saved}</Notice> : null}
      <ProductDetailView
        product={product}
        imageUrls={imageUrls}
        profileHref={(profileSlug) => `/app/students/${profileSlug}`}
      />
      <ProductReviews
        productId={product.id}
        engagement={engagement}
        deletedReview={reviewDeleted ? { undoId: undoTarget(query.undo) } : undefined}
        viewer={{
          studentId: scope.ownStudentId ?? null,
          canEngage: canEngage(access.data.viewer, scope, product),
          isOwner,
          profileHref: (profileSlug) => `/app/students/${profileSlug}`,
        }}
      />
    </div>
  );
}
