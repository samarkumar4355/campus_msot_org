import { z } from "zod";

import { PRODUCT_CATEGORIES, PRODUCT_STAGES } from "@campus-msot/db";

import { PROFILE_SLUG_PATTERN } from "../profiles/slug";
import { safeHttpsUrlSchema } from "../validation/url";

const text = (max: number, message: string) =>
  z.string().trim().min(1, message).max(max, `Use at most ${max} characters.`);
const optionalLink = safeHttpsUrlSchema.nullish().transform((value) => value ?? null);

export const PRODUCT_LIMITS = {
  techTags: 15,
  techTagChars: 30,
  members: 10,
  screenshots: 5,
  logoBytes: 1024 * 1024,
  screenshotBytes: 2 * 1024 * 1024,
} as const;

export const productMemberInputSchema = z.strictObject({
  profileSlug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(PROFILE_SLUG_PATTERN, "Use the member's profile link, like aarav-sharma-1a2b."),
  role: text(60, "Enter the member's role."),
});

export const productFieldsSchema = z.strictObject({
  name: text(60, "Enter the product name."),
  tagline: text(120, "Enter a one-line tagline."),
  description: text(4000, "Describe the product."),
  category: z.enum(PRODUCT_CATEGORIES, "Choose a category."),
  stage: z.enum(PRODUCT_STAGES, "Choose a stage."),
  techTags: z
    .array(z.string().trim().min(1).max(PRODUCT_LIMITS.techTagChars))
    .max(PRODUCT_LIMITS.techTags, `Use at most ${PRODUCT_LIMITS.techTags} tags.`)
    .transform((tags) => [...new Set(tags)]),
  liveUrl: optionalLink,
  repoUrl: optionalLink,
  demoUrl: optionalLink,
  members: z
    .array(productMemberInputSchema)
    .max(PRODUCT_LIMITS.members, `Add at most ${PRODUCT_LIMITS.members} members.`),
});
export type ProductFields = z.output<typeof productFieldsSchema>;

export const productCreateSchema = z.strictObject({
  fields: productFieldsSchema,
  sourceWorkItemId: z.uuid().nullish(),
});
export const productUpdateSchema = z.strictObject({ id: z.uuid(), fields: productFieldsSchema });
export const productTargetSchema = z.strictObject({ id: z.uuid() });
export const productVisibilitySchema = z.strictObject({ id: z.uuid(), hidden: z.boolean() });

export const PRODUCT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type ProductImageType = (typeof PRODUCT_IMAGE_TYPES)[number];

export const productImageSchema = z.strictObject({
  id: z.uuid(),
  kind: z.enum(["logo", "screenshot"]),
  contentType: z.enum(PRODUCT_IMAGE_TYPES, "Use a PNG, JPG or WebP image."),
  bytes: z.instanceof(Uint8Array),
});
/** No screenshot id removes the logo. */
export const productImageRemoveSchema = z.strictObject({
  id: z.uuid(),
  screenshotId: z.uuid().nullish(),
});
