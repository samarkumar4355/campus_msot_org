import Link from "next/link";

import { scopeFor } from "@campus-msot/core/authz";

import type { Metadata } from "next";

import { RestoreProductForm } from "@/components/products/product-forms";
import { ProductFilterForm, ProductGrid } from "@/components/products/product-views";
import { PermissionDenied } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import {
  loadProductList,
  productFilters,
  undoTarget,
  type ProductSearchParams,
} from "@/lib/products-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = { title: "Products", robots: { index: false, follow: false } };

/** Every campus's products, for every signed-in member. */
export default async function ProductsPage({
  searchParams,
}: {
  searchParams: ProductSearchParams;
}) {
  const access = await checkMemberZoneAccess("/app/products");
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const params = await searchParams;
  const mine = params.mine === "1";
  const undoId = undoTarget(params.undo);
  const scope = await scopeFor(access.data.viewer, "products", "read", { studentContext: true });
  const { products, campuses, imageUrls } = await loadProductList(
    scope,
    productFilters(params, mine),
  );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Products</h1>
          <p className="text-text-muted">What students across every campus are building.</p>
        </div>
        <Link className="text-accent-text underline" href="/app/products/new">
          Add your product
        </Link>
      </header>
      {params.saved === "deleted" ? (
        <Notice>
          <div className="flex flex-wrap items-center gap-3">
            <span>Product deleted.</span>
            {undoId ? <RestoreProductForm id={undoId} zone="app" /> : null}
          </div>
        </Notice>
      ) : null}
      <nav aria-label="Whose products" className="flex gap-3">
        <Link
          aria-current={!mine ? "page" : undefined}
          className="rounded-control border border-border-subtle px-3 py-2 aria-[current=page]:bg-surface-sunken"
          href="/app/products"
        >
          All products
        </Link>
        <Link
          aria-current={mine ? "page" : undefined}
          className="rounded-control border border-border-subtle px-3 py-2 aria-[current=page]:bg-surface-sunken"
          href="/app/products?mine=1"
        >
          My products
        </Link>
      </nav>
      <ProductFilterForm
        action="/app/products"
        values={params}
        campuses={campuses}
        extra={mine ? <input type="hidden" name="mine" value="1" /> : null}
      />
      <ProductGrid
        products={products}
        imageUrls={imageUrls}
        hrefFor={(product) => `/app/products/${product.slug}`}
      />
    </div>
  );
}
