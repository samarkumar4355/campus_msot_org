import { z } from "zod";

import { safeExternalUrlSchema } from "../url";

export const CLUB_CATEGORIES = [
  "technical",
  "entrepreneurship",
  "sports",
  "cultural",
  "community",
  "other",
] as const;

export const CLUB_MEMBER_ROLES = ["member", "lead"] as const;

export const clubSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Slug must be at least 2 characters.")
  .max(100, "Slug must be at most 100 characters.")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens.");

export const clubMentorSchema = z.strictObject({
  name: z.string().trim().min(1, "Mentor name is required.").max(120),
  role: z.string().trim().max(120).optional(),
});

export type ClubMentorInput = z.infer<typeof clubMentorSchema>;

export const clubFieldsSchema = z.strictObject({
  slug: clubSlugSchema,
  name: z.string().trim().min(1, "Club name is required.").max(120),
  category: z.enum(CLUB_CATEGORIES),
  description: z.string().trim().min(1, "Description is required.").max(10_000),
  logoUrl: safeExternalUrlSchema.nullable(),
  leadStudentId: z.uuid().nullable(),
  mentors: z.array(clubMentorSchema).max(20).default([]),
});

export type ClubFields = z.infer<typeof clubFieldsSchema>;

export const clubCreateSchema = z.strictObject({
  fields: clubFieldsSchema,
  campusId: z.uuid().optional(),
});

export const clubUpdateSchema = z.strictObject({
  id: z.uuid(),
  fields: clubFieldsSchema,
  campusId: z.uuid().optional(),
});

export const clubDeleteSchema = z.strictObject({
  id: z.uuid(),
});

export const clubMembershipToggleSchema = z.strictObject({
  clubId: z.uuid(),
});
