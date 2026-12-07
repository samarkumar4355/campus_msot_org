import {
  listProductCampuses,
  listProducts,
  productImageUrls,
  type ProductDetail,
  type ProductFilters,
} from "@campus-msot/core/products";

import type { ProductFormValues } from "@/components/products/product-forms";
import type { ProductFilterValues } from "@/components/products/product-views";
import type { Scope } from "@campus-msot/core/authz";

import { isProductCategory, isProductStage } from "@/lib/product-labels";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ProductSearchParams = Promise<
  ProductFilterValues & { saved?: string; mine?: string; undo?: string }
>;

/** The id in `?undo=` after a delete, if it looks like one (the restore action checks the rest). */
export function undoTarget(value?: string): string | null {
  return value && UUID.test(value) ? value : null;
}

/** Query string → safe filters (unknown values are ignored, never passed to SQL). */
export function productFilters(values: ProductFilterValues, mine = false): ProductFilters {
  return {
    ...(values.q?.trim() ? { q: values.q.trim().slice(0, 100) } : {}),
    ...(values.campus && UUID.test(values.campus) ? { campusId: values.campus } : {}),
    ...(isProductCategory(values.category) ? { category: values.category } : {}),
    ...(isProductStage(values.stage) ? { stage: values.stage } : {}),
    ...(values.tag?.trim() ? { tag: values.tag.trim().slice(0, 30) } : {}),
    ...(mine ? { mine: true } : {}),
    ...(values.sort === "top" || values.sort === "reviewed" ? { sort: values.sort } : {}),
  };
}

/** Products, campuses for the filter and signed logo URLs, for a list page. */
export async function loadProductList(scope: Scope, filters: ProductFilters) {
  const [products, campuses] = await Promise.all([
    listProducts(scope, filters),
    listProductCampuses(scope),
  ]);
  const imageUrls = await productImageUrls(products.map((p) => p.logoPath));
  return { products, campuses, imageUrls };
}

export function productDetailImageUrls(product: ProductDetail) {
  return productImageUrls([product.logoPath, ...product.screenshots.map((s) => s.path)]);
}

export function productFormValues(product: ProductDetail): ProductFormValues {
  return {
    id: product.id,
    name: product.name,
    tagline: product.tagline,
    description: product.description,
    category: product.category,
    stage: product.stage,
    techTags: product.techTags,
    liveUrl: product.liveUrl,
    repoUrl: product.repoUrl,
    demoUrl: product.demoUrl,
    members: product.members
      .filter((m) => m.profileSlug)
      .map((m) => `${m.profileSlug}, ${m.role}`)
      .join("\n"),
  };
}
