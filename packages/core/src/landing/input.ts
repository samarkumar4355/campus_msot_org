import { z } from "zod";

import { parseSafeExternalUrl, safeExternalUrlSchema } from "../url";

const MAX_INTERNAL_LINK_LENGTH = 2048;

export function isValidLandingLink(value: string): boolean {
  const raw = value.trim();
  if (raw.length === 0 || raw.length > MAX_INTERNAL_LINK_LENGTH) return false;
  // eslint-disable-next-line no-control-regex -- rejecting control characters is a security check
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) return false;

  if (raw.startsWith("/")) {
    if (raw.startsWith("//") || raw.includes("\\")) return false;
    try {
      const parsed = new URL(raw, "https://same-origin.invalid");
      return (
        parsed.origin === "https://same-origin.invalid" &&
        parsed.username === "" &&
        parsed.password === "" &&
        parsed.pathname.startsWith("/") &&
        !parsed.pathname.startsWith("//")
      );
    } catch {
      return false;
    }
  }

  return parseSafeExternalUrl(raw).ok;
}

export const landingCardLinkSchema = z
  .string()
  .trim()
  .min(1, "Link is required.")
  .max(MAX_INTERNAL_LINK_LENGTH)
  .refine(
    isValidLandingLink,
    "Link must be an internal path (starting with /) or an https:// URL.",
  );

export const landingCardFieldsSchema = z.strictObject({
  title: z.string().trim().min(1, "Title is required.").max(120),
  description: z.string().trim().min(1, "Description is required.").max(500),
  link: landingCardLinkSchema,
  imageUrl: safeExternalUrlSchema.nullable(),
  order: z.coerce.number().int().min(0).max(10_000).default(0),
  active: z.boolean().default(true),
});

export type LandingCardFields = z.infer<typeof landingCardFieldsSchema>;

export const landingCardCreateSchema = z.strictObject({
  fields: landingCardFieldsSchema,
});

export const landingCardUpdateSchema = z.strictObject({
  id: z.uuid(),
  fields: landingCardFieldsSchema,
});

export const landingCardDeleteSchema = z.strictObject({
  id: z.uuid(),
});
