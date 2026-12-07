// plan.md §9.3 Tenancy and organisation. Campuses, sessions, batches and sections are data, so a
// new campus needs no code change (HQ-02 / CAMP-01).
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { citext, idColumn, timestamps } from "./columns";
import { batchStatus, campusStatus, emailDomainKind } from "./enums";

export const campus = pgTable(
  "campus",
  {
    id: idColumn(),
    slug: citext("slug").notNull(),
    name: text("name").notNull(),
    displayLabel: text("display_label"),
    city: text("city"),
    state: text("state"),
    /** Public blurb for /campuses/[slug] (P2-AC-2; added to plan.md §9.3). */
    description: text("description"),
    status: campusStatus("status").notNull().default("active"),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps(),
  },
  (t) => [
    unique("campus_slug_key").on(t.slug),
    // Cast to text: on citext the `~` operator is case-insensitive, which would admit "ABC".
    check("campus_slug_format_check", sql`(${t.slug})::text ~ '^[a-z0-9-]{2,40}$'`),
    check("campus_name_length_check", sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    check("campus_settings_object_check", sql`jsonb_typeof(${t.settings}) = 'object'`),
  ],
);

export const academicSession = pgTable(
  "academic_session",
  {
    id: idColumn(),
    /** e.g. "2026-27". */
    label: text("label").notNull(),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    endsOn: date("ends_on", { mode: "string" }).notNull(),
    isCurrent: boolean("is_current").notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    unique("academic_session_label_key").on(t.label),
    // At most one current session.
    uniqueIndex("academic_session_one_current_idx")
      .on(t.isCurrent)
      .where(sql`${t.isCurrent}`),
    check("academic_session_dates_check", sql`${t.endsOn} > ${t.startsOn}`),
  ],
);

export const program = pgTable(
  "program",
  {
    id: idColumn(),
    /** e.g. "BTECH-CSE". Used for opportunity eligibility (degree and branch). */
    code: text("code").notNull(),
    name: text("name").notNull(),
    durationYears: smallint("duration_years").notNull(),
    ...timestamps(),
  },
  (t) => [
    unique("program_code_key").on(t.code),
    check("program_duration_years_check", sql`${t.durationYears} BETWEEN 1 AND 6`),
  ],
);

export const batch = pgTable(
  "batch",
  {
    id: idColumn(),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campus.id),
    programId: uuid("program_id").references(() => program.id),
    startYear: smallint("start_year").notNull(),
    endYear: smallint("end_year").notNull(),
    /** e.g. "2025–2029". */
    label: text("label").notNull(),
    status: batchStatus("status").notNull().default("active"),
    ...timestamps(),
  },
  (t) => [
    // NULLS NOT DISTINCT (PostgreSQL 15+): two program-less batches of one campus and start year
    // are duplicates too. Its leading column also serves as the campus_id index.
    unique("batch_campus_program_start_year_key")
      .on(t.campusId, t.programId, t.startYear)
      .nullsNotDistinct(),
    index("batch_program_id_idx").on(t.programId),
    check("batch_years_check", sql`${t.endYear} > ${t.startYear}`),
    check("batch_start_year_range_check", sql`${t.startYear} BETWEEN 2000 AND 2100`),
  ],
);

export const section = pgTable(
  "section",
  {
    id: idColumn(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => batch.id),
    /** e.g. "A". */
    code: text("code").notNull(),
    ...timestamps(),
  },
  (t) => [
    unique("section_batch_code_key").on(t.batchId, t.code),
    check("section_code_length_check", sql`char_length(${t.code}) BETWEEN 1 AND 16`),
  ],
);

/** Year of study is explicit data per (batch, session), so it never drifts (plan.md §9.3). */
export const batchSessionYear = pgTable(
  "batch_session_year",
  {
    batchId: uuid("batch_id")
      .notNull()
      .references(() => batch.id),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => academicSession.id),
    yearOfStudy: smallint("year_of_study").notNull(),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ name: "batch_session_year_pkey", columns: [t.batchId, t.sessionId] }),
    index("batch_session_year_session_id_idx").on(t.sessionId),
    check("batch_session_year_year_check", sql`${t.yearOfStudy} BETWEEN 1 AND 6`),
  ],
);

export const allowedEmailDomain = pgTable(
  "allowed_email_domain",
  {
    id: idColumn(),
    domain: citext("domain").notNull(),
    kind: emailDomainKind("kind").notNull(),
    campusHintId: uuid("campus_hint_id").references(() => campus.id),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    unique("allowed_email_domain_domain_kind_key").on(t.domain, t.kind),
    index("allowed_email_domain_campus_hint_id_idx").on(t.campusHintId),
    // Stored in lower case, as a bare host name (no scheme, no "@", at least one dot). A leading
    // "*." (any subdomain) is allowed only when HQ enters it explicitly (Prompt 7.4, migration 0007).
    check(
      "allowed_email_domain_format_check",
      sql`(${t.domain})::text ~ '^(\\*\\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'`,
    ),
  ],
);

/** Typed settings (keys and Zod schemas live in `@campus-msot/core/settings`). */
export const systemSetting = pgTable(
  "system_setting",
  {
    key: text("key").primaryKey(),
    value: jsonb("value").notNull(),
    /** User who last changed it (NULL for seeds and system writes). */
    updatedBy: uuid("updated_by").references(() => user.id),
    ...timestamps(),
  },
  (t) => [
    check(
      "system_setting_key_format_check",
      sql`${t.key} ~ '^[a-z][a-zA-Z0-9]*(\\.[a-z][a-zA-Z0-9]*)+$'`,
    ),
  ],
);
