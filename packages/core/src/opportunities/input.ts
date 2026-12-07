import { z } from "zod";

import {
  OPPORTUNITY_CATEGORIES,
  OPPORTUNITY_GENDERS,
  OPPORTUNITY_MODES,
  OPPORTUNITY_PERIODS,
  OPPORTUNITY_SUBCATEGORIES,
} from "@campus-msot/db";

const optionalText = (max: number) => z.string().trim().max(max).nullable();
const textList = z.array(z.string().trim().min(1).max(120)).max(30);
const httpsUrl = z
  .url()
  .refine((value) => new URL(value).protocol === "https:", "HTTPS is required.");
const optionalUrl = httpsUrl.nullable();
const optionalDate = z.coerce.date().nullable();
const optionalMoney = z.number().finite().min(0).max(999_999_999).nullable();
const optionalAge = z.number().int().min(14).max(100).nullable();

export const opportunityFieldsSchema = z
  .strictObject({
    category: z.enum(OPPORTUNITY_CATEGORIES),
    subcategory: z.enum(OPPORTUNITY_SUBCATEGORIES).nullable(),
    title: z.string().trim().min(1).max(200),
    organiser: z.string().trim().min(1).max(200),
    organiserType: z
      .enum(["corporate", "university", "government", "community", "other"])
      .nullable()
      .optional(),
    editionYear: z.number().int().min(2000).max(2100).nullable().optional(),
    descriptionMd: z.string().trim().min(1).max(20_000),
    applyUrl: httpsUrl,
    sourceUrl: optionalUrl,
    mode: z.enum(OPPORTUNITY_MODES).nullable(),
    locations: textList,
    isPaid: z.boolean().nullable(),
    compMin: optionalMoney,
    compMax: optionalMoney,
    currency: optionalText(3),
    compPeriod: z.enum(OPPORTUNITY_PERIODS).nullable(),
    opensAt: optionalDate,
    deadlineAt: optionalDate,
    deadlineTz: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }, "Choose a valid IANA time zone."),
    startsOn: z.iso.date().nullable(),
    endsOn: z.iso.date().nullable(),
    eligYears: z.array(z.number().int().min(1).max(6)).max(6),
    eligDegrees: textList,
    eligBranches: textList,
    eligMinAge: optionalAge,
    eligMaxAge: optionalAge,
    eligGender: z.enum(OPPORTUNITY_GENDERS),
    eligGenderNote: optionalText(500),
    eligRegions: textList,
    experienceLevel: optionalText(120),
    skills: textList,
    requiredDocuments: textList,
    eligibilityNotes: optionalText(2000),
    contact: optionalText(500),
    bannerUrl: optionalUrl,
  })
  .superRefine((value, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (value.opensAt && value.deadlineAt && value.deadlineAt < value.opensAt)
      issue("deadlineAt", "Deadline must be after opening.");
    if (value.startsOn && value.endsOn && value.endsOn < value.startsOn)
      issue("endsOn", "End date must be after start date.");
    if (value.compMin !== null && value.compMax !== null && value.compMin > value.compMax)
      issue("compMax", "Maximum must be at least minimum.");
    if ((value.compMin !== null || value.compMax !== null) && !value.currency)
      issue("currency", "Currency is required with compensation amounts.");
    if (
      value.eligMinAge !== null &&
      value.eligMaxAge !== null &&
      value.eligMinAge > value.eligMaxAge
    )
      issue("eligMaxAge", "Maximum age must be at least minimum age.");
    if ((value.category === "internship" || value.category === "job") && value.mode === null)
      issue("mode", "Mode is required for internships and jobs.");
    if ((value.category === "internship" || value.category === "job") && value.isPaid === null)
      issue("isPaid", "Compensation status is required for internships and jobs.");
    if (value.eligGender === "other" && !value.eligGenderNote)
      issue("eligGenderNote", "Explain other gender eligibility.");
  });

export type OpportunityFields = z.infer<typeof opportunityFieldsSchema>;
export const opportunityCreateSchema = z.strictObject({
  fields: opportunityFieldsSchema,
  targetCampusIds: z.array(z.uuid()).max(100),
  targetsAll: z.boolean(),
  campusId: z.uuid().optional(),
});
export const opportunityUpdateSchema = z.strictObject({
  id: z.uuid(),
  fields: opportunityFieldsSchema,
  targetCampusIds: z.array(z.uuid()).max(100),
  targetsAll: z.boolean(),
  campusId: z.uuid().optional(),
});
export const opportunityStatusSchema = z.strictObject({
  id: z.uuid(),
  status: z.enum(["draft", "published", "archived"]),
});
export const opportunityDeleteSchema = z.strictObject({ id: z.uuid() });
