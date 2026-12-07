import { z } from "zod";

import { safeHttpsUrlSchema } from "../validation/url";

const text = (max: number, message: string) => z.string().trim().min(1, message).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value.length ? value : null))
    .nullish()
    .transform((value) => value ?? null);

export const BLOG_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const blogFieldsSchema = z.strictObject({
  title: text(200, "Enter a title."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Use at least 3 characters.")
    .max(80, "Use at most 80 characters.")
    .regex(BLOG_SLUG_PATTERN, "Use lowercase letters, numbers and single hyphens."),
  summary: optionalText(300),
  bodyMd: text(20_000, "Write the post."),
});
export type BlogFields = z.output<typeof blogFieldsSchema>;

export const blogCreateSchema = z.strictObject({ fields: blogFieldsSchema });
export const blogUpdateSchema = z.strictObject({ id: z.uuid(), fields: blogFieldsSchema });
export const blogDeleteSchema = z.strictObject({ id: z.uuid() });

export const meetingFieldsSchema = z.strictObject({
  heldOn: z.iso.date("Choose the meeting date."),
  title: text(200, "Enter a title."),
  agenda: text(10_000, "Write the agenda."),
  notes: optionalText(20_000),
  meetingUrl: safeHttpsUrlSchema.nullish().transform((value) => value ?? null),
});
export type MeetingFields = z.output<typeof meetingFieldsSchema>;

export const meetingCreateSchema = z.strictObject({ fields: meetingFieldsSchema });
export const meetingUpdateSchema = z.strictObject({ id: z.uuid(), fields: meetingFieldsSchema });
export const meetingDeleteSchema = z.strictObject({ id: z.uuid() });
