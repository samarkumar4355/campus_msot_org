"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { ForbiddenError, NotFoundError, ValidationError } from "@campus-msot/core/authz";
import {
  createProductAction,
  deleteProductAction,
  productFieldsSchema,
  productMemberInputSchema,
  removeProductFiles,
  removeProductImageAction,
  restoreProductAction,
  setProductVisibilityAction,
  updateProductAction,
  uploadProductImageAction,
} from "@campus-msot/core/products";
import { StorageConfigError, StorageError } from "@campus-msot/core/storage";
import { safeHttpsUrlSchema } from "@campus-msot/core/validation/url";

import type { FormState } from "@/lib/form-state";

import { submitForm } from "@/lib/hq-form";

// Form handlers for products. The owner edits in /app; the campus president in /admin. The hidden
// `zone` field only picks where to go after saving; the core actions decide who may do what.

const shape = productFieldsSchema.shape;
/** Empty means "no link"; anything else must be a safe https:// URL. */
const optionalUrl = z
  .string()
  .optional()
  .transform((value) => value?.trim() || null)
  .pipe(safeHttpsUrlSchema.nullable());

/** "aarav-sharma-1a2b, Designer" per line; a full profile link works too. */
const membersField = z
  .string()
  .optional()
  .transform((raw, ctx) => {
    const lines = (raw ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const members: z.output<typeof productMemberInputSchema>[] = [];
    for (const line of lines) {
      const [link = "", ...role] = line.split(",");
      const profileSlug = link.trim().replace(/\/+$/, "").split("/").pop() ?? "";
      const parsed = productMemberInputSchema.safeParse({ profileSlug, role: role.join(",") });
      if (!parsed.success) {
        ctx.addIssue({ code: "custom", message: `${line}: ${parsed.error.issues[0]?.message}` });
        return z.NEVER;
      }
      members.push(parsed.data);
    }
    return members;
  })
  .pipe(shape.members);

const productForm = z.object({
  zone: z.enum(["app", "admin"]).default("app"),
  name: shape.name,
  tagline: shape.tagline,
  description: shape.description,
  category: shape.category,
  stage: shape.stage,
  techTags: z
    .string()
    .optional()
    .transform((raw) =>
      (raw ?? "")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
    )
    .pipe(shape.techTags),
  liveUrl: optionalUrl,
  repoUrl: optionalUrl,
  demoUrl: optionalUrl,
  members: membersField,
});
const createForm = productForm.extend({ sourceWorkItemId: z.uuid().optional().or(z.literal("")) });
const editForm = productForm.extend({ id: z.uuid() });
const targetForm = z.object({ id: z.uuid(), zone: z.enum(["app", "admin"]).default("app") });
const visibilityForm = targetForm.extend({ hidden: z.enum(["true", "false"]) });

function refresh() {
  revalidatePath("/app/products", "layout");
  revalidatePath("/admin/products", "layout");
  revalidatePath("/hq/products", "layout");
}

/** Admins stay on the product's admin page; owners see the product after saving, else edit. */
function productPath(zone: "app" | "admin", result: { id: string; slug: string }, saved: string) {
  if (zone === "admin") return `/admin/products/${result.id}?saved=${saved}`;
  return saved === "updated"
    ? `/app/products/${result.slug}?saved=${saved}`
    : `/app/products/${result.slug}/edit?saved=${saved}`;
}

export async function createProductFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return submitForm(
    createForm,
    form,
    async ({ zone: _zone, sourceWorkItemId, ...fields }) => {
      const result = await createProductAction(
        { fields, sourceWorkItemId: sourceWorkItemId || null },
        { headers: await headers() },
      );
      refresh();
      return result;
    },
    {
      successPath: (result) => `/app/products/${result.slug}/edit?saved=created`,
      reauthNext: "/app/products/new",
    },
  );
}

export async function updateProductFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  let zone: "app" | "admin" = "app";
  return submitForm(
    editForm,
    form,
    async ({ id, zone: from, ...fields }) => {
      zone = from;
      const result = await updateProductAction({ id, fields }, { headers: await headers() });
      refresh();
      return result;
    },
    { successPath: (result) => productPath(zone, result, "updated"), reauthNext: "/app/products" },
  );
}

export async function productVisibilityFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  let zone: "app" | "admin" = "app";
  return submitForm(
    visibilityForm,
    form,
    async ({ id, hidden, zone: from }) => {
      zone = from;
      const result = await setProductVisibilityAction(
        { id, hidden: hidden === "true" },
        { headers: await headers() },
      );
      refresh();
      return result;
    },
    {
      successPath: (result) => productPath(zone, result, "visibility"),
      reauthNext: "/app/products",
    },
  );
}

export async function deleteProductFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  let zone: "app" | "admin" = "app";
  return submitForm(
    targetForm,
    form,
    async ({ id, zone: from }) => {
      zone = from;
      const result = await deleteProductAction({ id }, { headers: await headers() });
      refresh();
      return result;
    },
    {
      // The list page offers Undo for the product named in `undo`.
      successPath: (result) => `/${zone}/products?saved=deleted&undo=${result.id}`,
      reauthNext: "/app/products",
    },
  );
}

export async function restoreProductFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  let zone: "app" | "admin" = "app";
  return submitForm(
    targetForm,
    form,
    async ({ id, zone: from }) => {
      zone = from;
      const result = await restoreProductAction({ id }, { headers: await headers() });
      refresh();
      return result;
    },
    {
      successPath: (result) =>
        zone === "admin"
          ? `/admin/products/${result.id}?saved=restored`
          : `/app/products/${result.slug}?saved=restored`,
      reauthNext: "/app/products",
    },
  );
}

/** Expected image failures become a form message; anything else is a real error. */
function imageError(error: unknown): FormState {
  if (error instanceof ValidationError)
    return {
      status: "error",
      message: error.issues[0]?.message ?? error.message,
      fieldErrors: {},
      values: {},
    };
  if (error instanceof ForbiddenError || error instanceof NotFoundError)
    return { status: "error", message: error.message, fieldErrors: {}, values: {} };
  if (error instanceof StorageConfigError || error instanceof StorageError)
    return {
      status: "error",
      message: "Image storage is not available right now. Try again later.",
      fieldErrors: {},
      values: {},
    };
  throw error;
}

const imageForm = z.object({
  id: z.uuid(),
  zone: z.enum(["app", "admin"]).default("app"),
  kind: z.enum(["logo", "screenshot"]),
});

/** One image per request keeps each upload under Vercel's request body limit. */
export async function uploadProductImageFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const parsed = imageForm.safeParse({
    id: form.get("id"),
    zone: form.get("zone") ?? undefined,
    kind: form.get("kind"),
  });
  const file = form.get("file");
  if (!parsed.success) return imageError(new ValidationError("Reload the page and try again."));
  if (!(file instanceof File) || file.size === 0)
    return imageError(new ValidationError("Choose an image."));
  let result;
  try {
    result = await uploadProductImageAction(
      {
        id: parsed.data.id,
        kind: parsed.data.kind,
        contentType: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      },
      { headers: await headers() },
    );
  } catch (error) {
    return imageError(error);
  }
  await removeProductFiles(result.removedPaths);
  refresh();
  redirect(productPath(parsed.data.zone, result, "image") + "#media");
}

const removeImageForm = z.object({
  id: z.uuid(),
  zone: z.enum(["app", "admin"]).default("app"),
  screenshotId: z.uuid().optional(),
});

export async function removeProductImageFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const parsed = removeImageForm.safeParse({
    id: form.get("id"),
    zone: form.get("zone") ?? undefined,
    screenshotId: form.get("screenshotId") ?? undefined,
  });
  if (!parsed.success) return imageError(new ValidationError("Reload the page and try again."));
  let result;
  try {
    result = await removeProductImageAction(
      { id: parsed.data.id, screenshotId: parsed.data.screenshotId ?? null },
      { headers: await headers() },
    );
  } catch (error) {
    return imageError(error);
  }
  await removeProductFiles(result.removedPaths);
  refresh();
  redirect(productPath(parsed.data.zone, result, "image") + "#media");
}
