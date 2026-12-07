import type { ProductDetail } from "@campus-msot/core/products";

import {
  DeleteProductForm,
  ImageUploadForm,
  ProductForm,
  RemoveImageForm,
  VisibilityForm,
} from "@/components/products/product-forms";
import { ProductImage } from "@/components/products/product-image";
import { productFormValues } from "@/lib/products-page";

const MAX_SCREENSHOTS = 5;

/** Edit form, images, hide/show and delete: shared by the owner (/app) and the president (/admin). */
export function ProductManage({
  product,
  imageUrls,
  zone,
  canUnhide,
}: {
  readonly product: ProductDetail;
  readonly imageUrls: ReadonlyMap<string, string>;
  readonly zone: "app" | "admin";
  /** False when the owner looks at a product their campus president hid. */
  readonly canUnhide: boolean;
}) {
  const hidden = product.status === "hidden";
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Details</h2>
        <ProductForm key={product.id} zone={zone} product={productFormValues(product)} />
      </section>
      <section id="media" className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">Logo and screenshots</h2>
        <div className="flex flex-wrap items-start gap-4">
          {product.logoPath && imageUrls.get(product.logoPath) ? (
            <ProductImage
              src={imageUrls.get(product.logoPath) ?? ""}
              alt={`${product.name} logo`}
              className="size-20 rounded-card object-cover"
              placeholderClassName="size-20"
            />
          ) : null}
          <div className="flex flex-col gap-2">
            <ImageUploadForm
              id={product.id}
              zone={zone}
              kind="logo"
              label={product.logoPath ? "Replace logo" : "Logo"}
              hint="Square PNG, JPG or WebP, up to 1 MB."
            />
            {product.logoPath ? (
              <RemoveImageForm id={product.id} zone={zone} label="Remove logo" />
            ) : null}
          </div>
        </div>
        {product.screenshots.length ? (
          <ul className="flex flex-wrap gap-4">
            {product.screenshots.map((shot) => (
              <li key={shot.id} className="flex flex-col gap-1">
                {imageUrls.get(shot.path) ? (
                  <ProductImage
                    src={imageUrls.get(shot.path) ?? ""}
                    alt={`Screenshot ${shot.position + 1}`}
                    className="h-32 rounded-card border border-border-subtle object-contain"
                    placeholderClassName="h-32 w-48"
                  />
                ) : (
                  <p className="text-sm text-text-muted">Screenshot {shot.position + 1}</p>
                )}
                <RemoveImageForm
                  id={product.id}
                  zone={zone}
                  screenshotId={shot.id}
                  label="Remove"
                />
              </li>
            ))}
          </ul>
        ) : null}
        {product.screenshots.length < MAX_SCREENSHOTS ? (
          <ImageUploadForm
            id={product.id}
            zone={zone}
            kind="screenshot"
            label="Add a screenshot"
            hint={`PNG, JPG or WebP, up to 2 MB each. ${product.screenshots.length} of ${MAX_SCREENSHOTS} added.`}
          />
        ) : null}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Visibility</h2>
        <p className="text-text-muted">
          {hidden
            ? "Hidden: only the owner, their campus president and HQ can see it."
            : "Published: every signed-in member can see it."}
        </p>
        {!hidden || canUnhide ? (
          <VisibilityForm id={product.id} zone={zone} hidden={hidden} />
        ) : (
          <p className="text-sm">
            Your campus president hid this product. Ask them to show it again.
          </p>
        )}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Delete</h2>
        <p className="text-text-muted">The product disappears for everyone.</p>
        <DeleteProductForm id={product.id} zone={zone} />
      </section>
    </div>
  );
}
