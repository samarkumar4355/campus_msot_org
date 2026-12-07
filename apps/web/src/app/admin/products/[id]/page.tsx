import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { NotFoundError, scopeFor } from "@campus-msot/core/authz";
import { getProductById, getProductEngagement, productAccess } from "@campus-msot/core/products";

import { ProductManage } from "@/components/products/product-manage";
import { ProductReviews } from "@/components/products/product-reviews";
import { ProductDetailView } from "@/components/products/product-views";
import { Notice } from "@/components/ui/notice";
import { productDetailImageUrls } from "@/lib/products-page";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Product · Campus Admin" };

const SAVED: Readonly<Record<string, string>> = {
  updated: "Product saved.",
  image: "Images updated.",
  visibility: "Visibility saved.",
  review: "Review visibility saved.",
  restored: "Product restored.",
};

export default async function AdminProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const scope = await scopeFor(access.data.viewer, "products", "read");
  const product = await getProductById(scope, id.data).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const [imageUrls, engagement] = await Promise.all([
    productDetailImageUrls(product),
    getProductEngagement(scope, product),
  ]);
  const { isManager } = productAccess(access.data.viewer, scope, product);
  const saved = SAVED[(await searchParams).saved ?? ""];
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Link className="text-accent-text underline" href="/admin/products">
        Back to Products
      </Link>
      {saved ? <Notice>{saved}</Notice> : null}
      <ProductDetailView product={product} imageUrls={imageUrls} />
      <ProductReviews productId={product.id} engagement={engagement} viewer={{ isManager }} />
      {isManager ? (
        <section className="flex flex-col gap-3 border-t border-border-subtle pt-6">
          <h2 className="text-2xl font-semibold">Manage</h2>
          <ProductManage product={product} imageUrls={imageUrls} zone="admin" canUnhide />
        </section>
      ) : null}
    </div>
  );
}
