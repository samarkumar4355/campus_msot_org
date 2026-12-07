import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, primaryKey, text, unique, uuid } from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps, timestamptz } from "./columns";
import { student } from "./students";
import { campus } from "./tenancy";

export const CLUB_CATEGORIES = [
  "technical",
  "entrepreneurship",
  "sports",
  "cultural",
  "community",
  "other",
] as const;

export const CLUB_MEMBER_ROLES = ["member", "lead"] as const;

export interface ClubMentor {
  readonly name: string;
  readonly role?: string;
}

export const club = pgTable(
  "club",
  {
    id: idColumn(),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campus.id),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    category: text("category").$type<(typeof CLUB_CATEGORIES)[number]>().notNull(),
    description: text("description").notNull(),
    logoUrl: text("logo_url"),
    leadStudentId: uuid("lead_student_id").references(() => student.id, { onDelete: "set null" }),
    mentors: jsonb("mentors").$type<ClubMentor[]>().notNull().default([]),
    /** Nullable so `seed:dev` can populate DEMO clubs without creating user rows. */
    createdBy: uuid("created_by").references(() => user.id),
    updatedBy: uuid("updated_by").references(() => user.id),
    ...timestamps(),
  },
  (t) => [
    unique("club_campus_slug_key").on(t.campusId, t.slug),
    index("club_lead_student_idx").on(t.leadStudentId),
    check(
      "club_slug_format_check",
      sql`${t.slug} ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(${t.slug}) BETWEEN 2 AND 100`,
    ),
    check("club_name_check", sql`char_length(trim(${t.name})) BETWEEN 1 AND 120`),
    check("club_description_check", sql`char_length(trim(${t.description})) >= 1`),
    check(
      "club_category_check",
      sql`${t.category} IN ('technical','entrepreneurship','sports','cultural','community','other')`,
    ),
    check(
      "club_logo_https_check",
      sql`${t.logoUrl} IS NULL OR ${t.logoUrl} ~ '^https://[^[:space:]]+$'`,
    ),
    check("club_mentors_array_check", sql`jsonb_typeof(${t.mentors}) = 'array'`),
  ],
);

export const clubMembership = pgTable(
  "club_membership",
  {
    clubId: uuid("club_id")
      .notNull()
      .references(() => club.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id, { onDelete: "cascade" }),
    role: text("role").$type<(typeof CLUB_MEMBER_ROLES)[number]>().notNull().default("member"),
    joinedAt: timestamptz("joined_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.clubId, t.studentId] }),
    index("club_membership_student_idx").on(t.studentId),
    check("club_membership_role_check", sql`${t.role} IN ('member', 'lead')`),
  ],
);
