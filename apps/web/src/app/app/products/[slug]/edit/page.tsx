import Link from "next/link";
import { notFound } from "next/navigation";

import { NotFoundError, scopeFor } from "@campus-msot/core/authz";
import { getProductBySlug, productAccess } from "@campus-msot/core/products";

import type { Metadata } from "next";

import { ProductManage } from "@/components/products/product-manage";
import { PermissionDenied } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { productDetailImageUrls } from "@/lib/products-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Edit product",
  robots: { index: false, follow: false },
};

const SAVED: Readonly<Record<string, string>> = {
  created: "Product published. Add a logo and screenshots below.",
  image: "Images updated.",
  visibility: "Visibility saved.",
};

/** The owner's edit page. Campus presidents edit from /admin/products. */
export default async function EditProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { slug } = await params;
  const access = await checkMemberZoneAccess(`/app/products/${slug}/edit`);
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const scope = await scopeFor(access.data.viewer, "products", "read", { studentContext: true });
  const product = await getProductBySlug(scope, slug).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  if (!productAccess(access.data.viewer, scope, product).isOwner)
    return <PermissionDenied whoCanSee="The student who added this product." />;
  const imageUrls = await productDetailImageUrls(product);
  const saved = SAVED[(await searchParams).saved ?? ""];
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Link className="text-accent-text underline" href={`/app/products/${product.slug}`}>
        Back to {product.name}
      </Link>
      <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]">Edit {product.name}</h1>
      {saved ? <Notice>{saved}</Notice> : null}
      <ProductManage
        product={product}
        imageUrls={imageUrls}
        zone="app"
        canUnhide={product.status !== "hidden" || product.hiddenByOwner}
      />
    </div>
  );
}
