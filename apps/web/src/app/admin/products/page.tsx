import Link from "next/link";

import { scopeFor } from "@campus-msot/core/authz";

import { ProductFilterForm, ProductGrid } from "@/components/products/product-views";
import { Notice } from "@/components/ui/notice";
import { loadProductList, productFilters, type ProductSearchParams } from "@/lib/products-page";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Products · Campus Admin" };

/** All campuses' products; the president edits, hides or deletes their own campus's. */
export default async function AdminProductsPage({
  searchParams,
}: {
  searchParams: ProductSearchParams;
}) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const params = await searchParams;
  const mine = params.mine === "1";
  const scope = await scopeFor(access.data.viewer, "products", "read");
  const ownCampusId = scope.campusIds === "all" ? undefined : scope.campusIds[0];
  const { products, campuses, imageUrls } = await loadProductList(
    scope,
    productFilters(mine && ownCampusId ? { ...params, campus: ownCampusId } : params),
  );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold">Products</h1>
        <p className="text-text-muted">
          Products from every campus. You can edit, hide or delete those from{" "}
          {access.data.campusName}.
        </p>
      </header>
      {params.saved === "deleted" ? <Notice>Product deleted.</Notice> : null}
      <nav aria-label="Which campus" className="flex gap-3">
        <Link
          aria-current={!mine ? "page" : undefined}
          className="rounded-control border border-border-subtle px-3 py-2 aria-[current=page]:bg-surface-sunken"
          href="/admin/products"
        >
          All campuses
        </Link>
        <Link
          aria-current={mine ? "page" : undefined}
          className="rounded-control border border-border-subtle px-3 py-2 aria-[current=page]:bg-surface-sunken"
          href="/admin/products?mine=1"
        >
          My campus
        </Link>
      </nav>
      {mine ? null : (
        <ProductFilterForm action="/admin/products" values={params} campuses={campuses} />
      )}
      <ProductGrid
        products={products}
        imageUrls={imageUrls}
        hrefFor={(product) => `/admin/products/${product.id}`}
      />
    </div>
  );
}
