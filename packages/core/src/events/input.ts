import { z } from "zod";

import { safeExternalUrlSchema } from "../url";

export const EVENT_CATEGORIES = [
  "webinar",
  "workshop",
  "contest",
  "programme",
  "seminar",
  "meetup",
  "other",
] as const;

export const EVENT_VISIBILITIES = ["members", "public"] as const;

export const eventSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Slug must be at least 2 characters.")
  .max(160, "Slug must be at most 160 characters.")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens.");

const optionalSpeakerName = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .nullable()
  .transform((value) => (value === null || value === "" ? null : value));

export const eventFieldsSchema = z
  .strictObject({
    slug: eventSlugSchema,
    title: z.string().trim().min(1, "Title is required.").max(200),
    descriptionMd: z.string().trim().min(1, "Description is required.").max(20_000),
    posterUrl: safeExternalUrlSchema.nullable(),
    registrationUrl: safeExternalUrlSchema,
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    category: z.enum(EVENT_CATEGORIES),
    visibility: z.enum(EVENT_VISIBILITIES).default("members"),
    speakerName: optionalSpeakerName,
    speakerConsent: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.endsAt < value.startsAt) {
      ctx.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: "End time must be on or after start time.",
      });
    }
  });

export type EventFields = z.infer<typeof eventFieldsSchema>;

export const eventCreateSchema = z.strictObject({
  fields: eventFieldsSchema,
  campusId: z.uuid().nullable().optional(),
});

export const eventUpdateSchema = z.strictObject({
  id: z.uuid(),
  fields: eventFieldsSchema,
  campusId: z.uuid().nullable().optional(),
});

export const eventDeleteSchema = z.strictObject({
  id: z.uuid(),
});
