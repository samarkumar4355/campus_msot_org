import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps, timestamptz } from "./columns";
import { student } from "./students";
import { campus } from "./tenancy";

export const OPPORTUNITY_CATEGORIES = [
  "hackathon",
  "fellowship",
  "internship",
  "job",
  "other",
] as const;
export const OPPORTUNITY_SUBCATEGORIES = [
  "campus_ambassador",
  "workshop",
  "competition",
  "event",
  "community",
  "programme",
  "other",
] as const;
export const OPPORTUNITY_MODES = ["remote", "hybrid", "onsite"] as const;
export const OPPORTUNITY_ORGANISER_TYPES = [
  "corporate",
  "university",
  "government",
  "community",
  "other",
] as const;
export const OPPORTUNITY_PERIODS = ["hour", "month", "year", "total", "stipend_total"] as const;
export const OPPORTUNITY_GENDERS = ["any", "women_only", "women_and_nonbinary", "other"] as const;
export const OPPORTUNITY_STATUSES = ["draft", "published", "archived"] as const;
export const OPPORTUNITY_LIFECYCLE_STATUSES = [
  "upcoming",
  "open",
  "closing_soon",
  "closed",
] as const;
const tsvector = customType<{ data: string; driverData: string }>({ dataType: () => "tsvector" });

export const opportunity = pgTable(
  "opportunity",
  {
    id: idColumn(),
    category: text("category").$type<(typeof OPPORTUNITY_CATEGORIES)[number]>().notNull(),
    subcategory: text("subcategory").$type<(typeof OPPORTUNITY_SUBCATEGORIES)[number]>(),
    title: text("title").notNull(),
    organiser: text("organiser").notNull(),
    organiserType: text("organiser_type").$type<(typeof OPPORTUNITY_ORGANISER_TYPES)[number]>(),
    editionYear: integer("edition_year"),
    descriptionMd: text("description_md").notNull(),
    applyUrl: text("apply_url").notNull(),
    sourceUrl: text("source_url"),
    sourceId: uuid("source_id"),
    sourceExternalId: text("source_external_id"),
    origin: text("origin").$type<"manual">().notNull().default("manual"),
    mode: text("mode").$type<(typeof OPPORTUNITY_MODES)[number]>(),
    locations: text("locations")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    isPaid: boolean("is_paid"),
    compMin: numeric("comp_min", { precision: 12, scale: 2 }),
    compMax: numeric("comp_max", { precision: 12, scale: 2 }),
    currency: text("currency"),
    compPeriod: text("comp_period").$type<(typeof OPPORTUNITY_PERIODS)[number]>(),
    opensAt: timestamptz("opens_at"),
    deadlineAt: timestamptz("deadline_at"),
    deadlineTz: text("deadline_tz").notNull(),
    startsOn: date("starts_on", { mode: "string" }),
    endsOn: date("ends_on", { mode: "string" }),
    publishStatus: text("publish_status")
      .$type<(typeof OPPORTUNITY_STATUSES)[number]>()
      .notNull()
      .default("draft"),
    lifecycleStatus: text("lifecycle_status")
      .$type<(typeof OPPORTUNITY_LIFECYCLE_STATUSES)[number]>()
      .notNull()
      .default("open"),
    needsReview: boolean("needs_review").notNull().default(false),
    eligYears: integer("elig_years")
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    eligDegrees: text("elig_degrees")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    eligBranches: text("elig_branches")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    eligMinAge: integer("elig_min_age"),
    eligMaxAge: integer("elig_max_age"),
    eligGender: text("elig_gender")
      .$type<(typeof OPPORTUNITY_GENDERS)[number]>()
      .notNull()
      .default("any"),
    eligGenderNote: text("elig_gender_note"),
    eligRegions: text("elig_regions")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    experienceLevel: text("experience_level"),
    skills: text("skills")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    requiredDocuments: text("required_documents")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    eligibilityNotes: text("eligibility_notes"),
    contact: text("contact"),
    bannerUrl: text("banner_url"),
    ownerScope: text("owner_scope").$type<"campus" | "global">().notNull(),
    ownerCampusId: uuid("owner_campus_id").references(() => campus.id),
    targetsAll: boolean("targets_all").notNull().default(false),
    dedupeKey: text("dedupe_key"),
    sourceVerifiedAt: timestamptz("source_verified_at"),
    lastCheckedAt: timestamptz("last_checked_at"),
    searchVector: tsvector("search_vector"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => user.id),
    ...timestamps(),
  },
  (t) => [
    index("opportunity_status_deadline_idx").on(t.publishStatus, t.deadlineAt),
    index("opportunity_owner_campus_idx").on(t.ownerCampusId),
    index("opportunity_skills_gin_idx").using("gin", t.skills),
    index("opportunity_title_trgm_idx").using("gin", sql`${t.title} gin_trgm_ops`),
    index("opportunity_organiser_trgm_idx").using("gin", sql`${t.organiser} gin_trgm_ops`),
    index("opportunity_search_vector_idx").using("gin", t.searchVector),
    uniqueIndex("opportunity_source_external_key")
      .on(t.sourceId, t.sourceExternalId)
      .where(sql`${t.sourceId} IS NOT NULL AND ${t.sourceExternalId} IS NOT NULL`),
    check("opportunity_origin_check", sql`${t.origin} = 'manual'`),
    check(
      "opportunity_category_check",
      sql`${t.category} IN ('hackathon','fellowship','internship','job','other')`,
    ),
    check(
      "opportunity_subcategory_check",
      sql`${t.subcategory} IS NULL OR ${t.subcategory} IN ('campus_ambassador','workshop','competition','event','community','programme','other')`,
    ),
    check(
      "opportunity_mode_check",
      sql`${t.mode} IS NULL OR ${t.mode} IN ('remote','hybrid','onsite')`,
    ),
    check(
      "opportunity_comp_period_check",
      sql`${t.compPeriod} IS NULL OR ${t.compPeriod} IN ('hour','month','year','total','stipend_total')`,
    ),
    check("opportunity_status_check", sql`${t.publishStatus} IN ('draft','published','archived')`),
    check(
      "opportunity_lifecycle_status_check",
      sql`${t.lifecycleStatus} IN ('upcoming','open','closing_soon','closed')`,
    ),
    check(
      "opportunity_gender_check",
      sql`${t.eligGender} IN ('any','women_only','women_and_nonbinary','other')`,
    ),
    check(
      "opportunity_gender_note_check",
      sql`${t.eligGender} <> 'other' OR nullif(trim(${t.eligGenderNote}), '') IS NOT NULL`,
    ),
    check(
      "opportunity_owner_check",
      sql`(${t.ownerScope} = 'campus' AND ${t.ownerCampusId} IS NOT NULL AND ${t.targetsAll} = false) OR (${t.ownerScope} = 'global' AND ${t.ownerCampusId} IS NULL)`,
    ),
    check(
      "opportunity_dates_check",
      sql`${t.deadlineAt} IS NULL OR ${t.opensAt} IS NULL OR ${t.deadlineAt} >= ${t.opensAt}`,
    ),
    check(
      "opportunity_event_dates_check",
      sql`${t.endsOn} IS NULL OR ${t.startsOn} IS NULL OR ${t.endsOn} >= ${t.startsOn}`,
    ),
    check(
      "opportunity_comp_check",
      sql`(${t.compMin} IS NULL OR ${t.compMin} >= 0) AND (${t.compMax} IS NULL OR ${t.compMax} >= 0) AND (${t.compMin} IS NULL OR ${t.compMax} IS NULL OR ${t.compMin} <= ${t.compMax}) AND ((${t.compMin} IS NULL AND ${t.compMax} IS NULL) OR nullif(trim(${t.currency}), '') IS NOT NULL)`,
    ),
    check(
      "opportunity_age_check",
      sql`(${t.eligMinAge} IS NULL OR ${t.eligMinAge} BETWEEN 14 AND 100) AND (${t.eligMaxAge} IS NULL OR ${t.eligMaxAge} BETWEEN 14 AND 100) AND (${t.eligMinAge} IS NULL OR ${t.eligMaxAge} IS NULL OR ${t.eligMinAge} <= ${t.eligMaxAge})`,
    ),
    check(
      "opportunity_job_fields_check",
      sql`${t.category} NOT IN ('internship','job') OR (${t.mode} IS NOT NULL AND ${t.isPaid} IS NOT NULL)`,
    ),
    check("opportunity_apply_https_check", sql`${t.applyUrl} ~ '^https://[^[:space:]]+$'`),
    check("opportunity_deadline_tz_check", sql`nullif(trim(${t.deadlineTz}), '') IS NOT NULL`),
    check("opportunity_title_check", sql`char_length(trim(${t.title})) BETWEEN 1 AND 200`),
    check("opportunity_organiser_check", sql`char_length(trim(${t.organiser})) BETWEEN 1 AND 200`),
  ],
);

export const opportunityTargetCampus = pgTable(
  "opportunity_target_campus",
  {
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunity.id, { onDelete: "cascade" }),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campus.id),
  },
  (t) => [
    primaryKey({ columns: [t.opportunityId, t.campusId] }),
    index("opportunity_target_campus_campus_idx").on(t.campusId, t.opportunityId),
  ],
);

export const opportunityBookmark = pgTable(
  "opportunity_bookmark",
  {
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id, { onDelete: "cascade" }),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunity.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.studentId, t.opportunityId] })],
);
