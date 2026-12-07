// plan.md §9.4 Identity, roles and students: the roster side. Accounts, sessions, roles and tokens
// live in ./auth.ts and ./identity.ts.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  jsonb,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { citext, idColumn, timestamps, timestamptz } from "./columns";
import { enrolmentReason, fieldAudience, studentStatus } from "./enums";
import { batch, campus, section } from "./tenancy";

/** Profile limits (plan.md §11.2), shared with the app-side Zod schemas. */
export const PROFILE_LIMITS = {
  bioMaxChars: 600,
  skillsMax: 30,
  otherLinksMax: 5,
  urlMaxChars: 2048,
} as const;

export const student = pgTable(
  "student",
  {
    id: idColumn(),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campus.id),
    rollNo: citext("roll_no").notNull(),
    fullName: text("full_name").notNull(),
    officialEmail: citext("official_email").notNull(),
    phone: text("phone"),
    status: studentStatus("status").notNull().default("invited"),
    /** The activated account (Phase 6 links it). NULL until activation; one student per user. */
    userId: uuid("user_id").references(() => user.id),
    activatedAt: timestamptz("activated_at"),
    deactivatedAt: timestamptz("deactivated_at"),
    deactivationReason: text("deactivation_reason"),
    ...timestamps(),
  },
  (t) => [
    // Leading column doubles as the campus_id index. Import also rejects a roll number that exists
    // on another campus (OQ-03 may promote this to a global unique constraint).
    unique("student_campus_roll_no_key").on(t.campusId, t.rollNo),
    unique("student_official_email_key").on(t.officialEmail),
    unique("student_user_id_key").on(t.userId),
    index("student_campus_status_idx").on(t.campusId, t.status),
    index("student_full_name_trgm_idx").using("gin", sql`${t.fullName} gin_trgm_ops`),
    check("student_roll_no_length_check", sql`char_length(${t.rollNo}) BETWEEN 1 AND 40`),
    check("student_full_name_length_check", sql`char_length(${t.fullName}) BETWEEN 1 AND 200`),
    check(
      "student_official_email_format_check",
      sql`(${t.officialEmail})::text ~ '^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$'`,
    ),
    check("student_phone_length_check", sql`char_length(${t.phone}) <= 32`),
  ],
);

/**
 * Batch and section history. One active row per student (partial unique). Trigger
 * `enrolment_scope_check` (migration 0002) rejects a batch outside the student's campus and a
 * section outside the batch.
 */
export const enrolment = pgTable(
  "enrolment",
  {
    id: idColumn(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => batch.id),
    sectionId: uuid("section_id").references(() => section.id),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    endsOn: date("ends_on", { mode: "string" }),
    isActive: boolean("is_active").notNull().default(true),
    reason: enrolmentReason("reason").notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("enrolment_one_active_per_student_idx")
      .on(t.studentId)
      .where(sql`${t.isActive}`),
    index("enrolment_student_id_starts_on_idx").on(t.studentId, t.startsOn),
    index("enrolment_batch_id_idx").on(t.batchId),
    index("enrolment_section_id_idx").on(t.sectionId),
    check("enrolment_dates_check", sql`${t.endsOn} IS NULL OR ${t.endsOn} >= ${t.startsOn}`),
  ],
);

export const studentProfile = pgTable(
  "student_profile",
  {
    studentId: uuid("student_id")
      .primaryKey()
      .references(() => student.id),
    bio: text("bio"),
    skills: text("skills")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    interests: text("interests")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    track: text("track"),
    githubUrl: text("github_url"),
    linkedinUrl: text("linkedin_url"),
    resumeUrl: text("resume_url"),
    portfolioUrl: text("portfolio_url"),
    /** Up to 5 extra `https://` links: `[{ label, url }]`. */
    otherLinks: jsonb("other_links")
      .$type<Array<{ label: string; url: string }>>()
      .notNull()
      .default([]),
    shareResumeWithMembers: boolean("share_resume_with_members").notNull().default(false),
    profileSlug: text("profile_slug")
      .notNull()
      .default(sql`''`),
    profileSlugRegeneratedAt: timestamptz("profile_slug_regenerated_at"),
    profileCompletedAt: timestamptz("profile_completed_at"),
    ...timestamps(),
  },
  (t) => [
    unique("student_profile_profile_slug_key").on(t.profileSlug),
    index("student_profile_skills_gin_idx").using("gin", t.skills),
    check(
      "student_profile_profile_slug_check",
      sql`${t.profileSlug} ~ '^[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]{4}$' AND char_length(${t.profileSlug}) BETWEEN 6 AND 100`,
    ),
    check(
      "student_profile_bio_length_check",
      sql`char_length(${t.bio}) <= ${sql.raw(String(PROFILE_LIMITS.bioMaxChars))}`,
    ),
    check(
      "student_profile_skills_count_check",
      sql`cardinality(${t.skills}) <= ${sql.raw(String(PROFILE_LIMITS.skillsMax))}`,
    ),
    check(
      "student_profile_other_links_check",
      sql`jsonb_typeof(${t.otherLinks}) = 'array' AND jsonb_array_length(${t.otherLinks}) <= ${sql.raw(String(PROFILE_LIMITS.otherLinksMax))}`,
    ),
    // Links are https only (plan.md §11.2, PRIV-06). Full normalisation is app-side (Phase 10).
    ...(["github_url", "linkedin_url", "resume_url", "portfolio_url"] as const).map((col) =>
      check(
        `student_profile_${col}_check`,
        sql`${sql.identifier(col)} ~ '^https://' AND char_length(${sql.identifier(col)}) <= ${sql.raw(String(PROFILE_LIMITS.urlMaxChars))}`,
      ),
    ),
  ],
);

/**
 * Per-student narrowing of a field's audience (or an opt-in where the field registry allows it,
 * e.g. resume → members). Which keys and audiences are legal is enforced by the field registry
 * (Phase 5); the table stores one choice per field.
 */
export const fieldVisibilityOverride = pgTable(
  "field_visibility_override",
  {
    id: idColumn(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id),
    fieldKey: text("field_key").notNull(),
    audience: fieldAudience("audience").notNull(),
    ...timestamps(),
  },
  (t) => [
    unique("field_visibility_override_student_field_key").on(t.studentId, t.fieldKey),
    check(
      "field_visibility_override_field_key_format_check",
      sql`${t.fieldKey} ~ '^[a-z][a-zA-Z0-9_]*(\\.[a-z][a-zA-Z0-9_]*)*$'`,
    ),
  ],
);
