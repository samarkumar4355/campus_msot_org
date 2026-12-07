import Link from "next/link";

import { scopeFor } from "@campus-msot/core/authz";
import { listOpenProductReports } from "@campus-msot/core/products";

import { ResolveReportForm } from "@/components/products/product-engagement-forms";
import { RestoreProductForm } from "@/components/products/product-forms";
import { ProductFilterForm, ProductGrid } from "@/components/products/product-views";
import { Notice } from "@/components/ui/notice";
import {
  loadProductList,
  productFilters,
  undoTarget,
  type ProductSearchParams,
} from "@/lib/products-page";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Products · Campus Admin" };

const REASONS: Readonly<Record<string, string>> = {
  spam: "Spam",
  offensive: "Offensive",
  fake: "Fake or misleading",
  other: "Other",
};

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
  const undoId = undoTarget(params.undo);
  const scope = await scopeFor(access.data.viewer, "products", "read");
  const ownCampusId = scope.campusIds === "all" ? undefined : scope.campusIds[0];
  const reports = await listOpenProductReports(scope);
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
      {params.saved === "deleted" ? (
        <Notice>
          <div className="flex flex-wrap items-center gap-3">
            <span>Product deleted.</span>
            {undoId ? <RestoreProductForm id={undoId} zone="admin" /> : null}
          </div>
        </Notice>
      ) : null}
      {params.saved === "report" ? <Notice>Report handled.</Notice> : null}
      <section id="reports" className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold tabular-nums">Open reports ({reports.length})</h2>
        {reports.length ? (
          <ul className="flex flex-col gap-3">
            {reports.map((report) => (
              <li
                key={report.id}
                className="flex min-w-0 flex-col gap-2 rounded-card border border-border-subtle bg-card-bg p-4"
              >
                <p className="font-medium [overflow-wrap:anywhere]">
                  <Link className="underline" href={`/admin/products/${report.productId}`}>
                    {report.productName}
                  </Link>{" "}
                  · {report.reviewId ? "a review" : "the product"} · {REASONS[report.reason]}
                </p>
                {report.reviewBody ? (
                  <p className="text-sm whitespace-pre-wrap text-text-muted [overflow-wrap:anywhere]">
                    Review: {report.reviewBody}
                  </p>
                ) : null}
                {report.note ? (
                  <p className="text-sm [overflow-wrap:anywhere]">Note: {report.note}</p>
                ) : null}
                <ResolveReportForm
                  reportId={report.id}
                  targetLabel={report.reviewId ? "review" : "product"}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-muted">No open reports for {access.data.campusName}.</p>
        )}
      </section>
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
