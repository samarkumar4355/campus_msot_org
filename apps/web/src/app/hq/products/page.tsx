import { scopeFor } from "@campus-msot/core/authz";

import { ProductFilterForm, ProductGrid } from "@/components/products/product-views";
import { loadProductList, productFilters, type ProductSearchParams } from "@/lib/products-page";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Products · HQ" };

/** HQ reads every product, hidden ones included; campus presidents moderate them. */
export default async function HqProductsPage({
  searchParams,
}: {
  searchParams: ProductSearchParams;
}) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const params = await searchParams;
  const { products, campuses, imageUrls } = await loadProductList(
    await scopeFor(access.data.viewer, "products", "read"),
    productFilters(params),
  );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold">Products</h1>
        <p className="text-text-muted">
          View only. Students add products; presidents moderate them.
        </p>
      </header>
      <ProductFilterForm action="/hq/products" values={params} campuses={campuses} />
      <ProductGrid
        products={products}
        imageUrls={imageUrls}
        hrefFor={(product) => `/hq/products/${product.slug}`}
      />
    </div>
  );
}
