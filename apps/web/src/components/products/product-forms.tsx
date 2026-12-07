"use client";

import { useActionState } from "react";

import { TAP_AREA } from "@/components/products/tap-area";
import { Input, Select, Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { fieldError, initialFormState, submittedValue, type FormState } from "@/lib/form-state";
import {
  createProductFormAction,
  deleteProductFormAction,
  productVisibilityFormAction,
  removeProductImageFormAction,
  restoreProductFormAction,
  updateProductFormAction,
  uploadProductImageFormAction,
} from "@/lib/product-actions";
import { CATEGORY_OPTIONS, STAGE_OPTIONS } from "@/lib/product-labels";

type Zone = "app" | "admin";

function field(state: FormState, name: string, initial?: string | null) {
  return {
    id: `product-${name}`,
    name,
    error: fieldError(state, name),
    defaultValue: submittedValue(state, name) ?? initial ?? "",
  };
}

export interface ProductFormValues {
  readonly id?: string;
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly category: string;
  readonly stage: string;
  readonly techTags: readonly string[];
  readonly liveUrl: string | null;
  readonly repoUrl: string | null;
  readonly demoUrl: string | null;
  /** One "profile-link, role" per line. */
  readonly members: string;
}

/** Create or edit a product. Saving publishes it straight away (no approval step). */
export function ProductForm({
  zone,
  product,
  sourceWorkItemId,
}: {
  readonly zone: Zone;
  readonly product?: ProductFormValues;
  readonly sourceWorkItemId?: string;
}) {
  const [state, formAction] = useActionState(
    product?.id ? updateProductFormAction : createProductFormAction,
    initialFormState,
  );
  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <FormStatusMessage
        state={state}
        idPrefix="product-"
        fieldLabels={{
          name: "Name",
          tagline: "Tagline",
          description: "Description",
          category: "Category",
          stage: "Stage",
          techTags: "Tech tags",
          liveUrl: "Live link",
          repoUrl: "Code repository",
          demoUrl: "Demo video",
          members: "Team",
          sourceWorkItemId: "Project",
        }}
      />
      <input type="hidden" name="zone" value={zone} />
      {product?.id ? <input type="hidden" name="id" value={product.id} /> : null}
      {sourceWorkItemId ? (
        <input type="hidden" name="sourceWorkItemId" value={sourceWorkItemId} />
      ) : null}
      <Input label="Name" required maxLength={60} {...field(state, "name", product?.name)} />
      <Input
        label="Tagline"
        hint="One line that says what it does."
        required
        maxLength={120}
        {...field(state, "tagline", product?.tagline)}
      />
      <Textarea
        label="Description"
        hint="What problem it solves, who uses it and how it works."
        required
        rows={8}
        maxLength={4000}
        {...field(state, "description", product?.description)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Category"
          required
          placeholder="Choose a category"
          options={CATEGORY_OPTIONS}
          {...field(state, "category", product?.category)}
        />
        <Select
          label="Stage"
          required
          placeholder="Choose a stage"
          options={STAGE_OPTIONS}
          {...field(state, "stage", product?.stage)}
        />
      </div>
      <Input
        label="Tech tags"
        hint="Comma separated, up to 15. For example: Next.js, PostgreSQL, Tailwind."
        {...field(state, "techTags", product?.techTags.join(", "))}
      />
      <Input
        label="Live link"
        hint="Optional https:// link where people can try it."
        type="url"
        {...field(state, "liveUrl", product?.liveUrl)}
      />
      <Input
        label="Code repository"
        hint="Optional https:// link."
        type="url"
        {...field(state, "repoUrl", product?.repoUrl)}
      />
      <Input
        label="Demo video"
        hint="Optional https:// link."
        type="url"
        {...field(state, "demoUrl", product?.demoUrl)}
      />
      <Textarea
        label="Team"
        hint="Optional. One member per line: their profile link, then a comma and their role. For example: aarav-sharma-1a2b, Designer. You are credited as the owner already."
        rows={3}
        {...field(state, "members", product?.members)}
      />
      <div>
        <SubmitButton loadingText="Saving…">
          {product?.id ? "Save changes" : "Publish product"}
        </SubmitButton>
      </div>
    </form>
  );
}

export function ImageUploadForm({
  id,
  zone,
  kind,
  label,
  hint,
}: {
  readonly id: string;
  readonly zone: Zone;
  readonly kind: "logo" | "screenshot";
  readonly label: string;
  readonly hint: string;
}) {
  const [state, formAction] = useActionState(uploadProductImageFormAction, initialFormState);
  const inputId = `product-${kind}-file`;
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <FormStatusMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="zone" value={zone} />
      <input type="hidden" name="kind" value={kind} />
      <label htmlFor={inputId} className="font-medium">
        {label}
      </label>
      <p className="text-sm text-text-muted">{hint}</p>
      <input
        id={inputId}
        name="file"
        type="file"
        required
        accept="image/png,image/jpeg,image/webp"
        className="text-sm"
      />
      <div>
        <SubmitButton variant="secondary" size="sm" className={TAP_AREA} loadingText="Uploading…">
          Upload
        </SubmitButton>
      </div>
    </form>
  );
}

export function RemoveImageForm({
  id,
  zone,
  screenshotId,
  label,
}: {
  readonly id: string;
  readonly zone: Zone;
  readonly screenshotId?: string;
  readonly label: string;
}) {
  const [state, formAction] = useActionState(removeProductImageFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-1">
      <FormStatusMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="zone" value={zone} />
      {screenshotId ? <input type="hidden" name="screenshotId" value={screenshotId} /> : null}
      <div>
        <SubmitButton variant="ghost" size="sm" className={TAP_AREA} loadingText="Removing…">
          {label}
        </SubmitButton>
      </div>
    </form>
  );
}

export function VisibilityForm({
  id,
  zone,
  hidden,
}: {
  readonly id: string;
  readonly zone: Zone;
  readonly hidden: boolean;
}) {
  const [state, formAction] = useActionState(productVisibilityFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <FormStatusMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="zone" value={zone} />
      <input type="hidden" name="hidden" value={hidden ? "false" : "true"} />
      <div>
        <SubmitButton variant="secondary" size="sm" className={TAP_AREA} loadingText="Saving…">
          {hidden ? "Show product again" : "Hide product"}
        </SubmitButton>
      </div>
    </form>
  );
}

export function DeleteProductForm({ id, zone }: { readonly id: string; readonly zone: Zone }) {
  const [state, formAction] = useActionState(deleteProductFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <FormStatusMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="zone" value={zone} />
      <div>
        <SubmitButton variant="danger" size="sm" className={TAP_AREA} loadingText="Deleting…">
          Delete product
        </SubmitButton>
      </div>
    </form>
  );
}

/** The Undo button shown after a product is deleted. */
export function RestoreProductForm({ id, zone }: { readonly id: string; readonly zone: Zone }) {
  const [state, formAction] = useActionState(restoreProductFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-1">
      <FormStatusMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="zone" value={zone} />
      <div>
        <SubmitButton variant="secondary" size="sm" className={TAP_AREA} loadingText="Restoring…">
          Undo
        </SubmitButton>
      </div>
    </form>
  );
}
