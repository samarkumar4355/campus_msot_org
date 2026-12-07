import Link from "next/link";
import { notFound } from "next/navigation";

import { NotFoundError, scopeFor } from "@campus-msot/core/authz";
import { getProductBySlug, getProductEngagement } from "@campus-msot/core/products";

import { ProductReviews } from "@/components/products/product-reviews";
import { ProductDetailView } from "@/components/products/product-views";
import { productDetailImageUrls } from "@/lib/products-page";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Product · HQ" };

export default async function HqProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const scope = await scopeFor(access.data.viewer, "products", "read");
  const product = await getProductBySlug(scope, (await params).slug).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const [imageUrls, engagement] = await Promise.all([
    productDetailImageUrls(product),
    getProductEngagement(scope, product),
  ]);
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Link className="text-accent-text underline" href="/hq/products">
        Back to Products
      </Link>
      <ProductDetailView product={product} imageUrls={imageUrls} />
      <ProductReviews productId={product.id} engagement={engagement} viewer={{}} />
    </div>
  );
}
