import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamptz, timestamps } from "./columns";
import { student } from "./students";
import { batch, campus, section } from "./tenancy";

export const scoringConfigVersion = pgTable(
  "scoring_config_version",
  {
    id: idColumn(),
    version: integer("version").notNull(),
    status: text("status").notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().notNull(),
    note: text("note"),
    createdBy: uuid("created_by").references(() => user.id),
    activatedBy: uuid("activated_by").references(() => user.id),
    activatedAt: timestamptz("activated_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("scoring_config_version_version_key").on(t.version),
    uniqueIndex("scoring_config_one_active_key")
      .on(t.status)
      .where(sql`${t.status} = 'active'`),
    index("scoring_config_status_idx").on(t.status),
  ],
);

export const readinessScoreCurrent = pgTable(
  "readiness_score_current",
  {
    studentId: uuid("student_id")
      .primaryKey()
      .references(() => student.id),
    configVersionId: uuid("config_version_id")
      .notNull()
      .references(() => scoringConfigVersion.id),
    total: numeric("total", { precision: 5, scale: 1 }).notNull(),
    academics: numeric("academics", { precision: 4, scale: 1 }).notNull(),
    dsa: numeric("dsa", { precision: 4, scale: 1 }).notNull(),
    projectsGithub: numeric("projects_github", { precision: 4, scale: 1 }).notNull(),
    openSource: numeric("open_source", { precision: 4, scale: 1 }).notNull(),
    hackathons: numeric("hackathons", { precision: 4, scale: 1 }).notNull(),
    category: text("category").notNull(),
    explanation: jsonb("explanation").$type<Record<string, unknown>>().notNull(),
    batchRank: integer("batch_rank"),
    batchSize: integer("batch_size"),
    campusRank: integer("campus_rank"),
    campusSize: integer("campus_size"),
    msotRank: integer("msot_rank"),
    msotSize: integer("msot_size"),
    msotYearRank: integer("msot_year_rank"),
    inputHash: text("input_hash").notNull(),
    computedAt: timestamptz("computed_at").notNull().defaultNow(),
  },
  (t) => [
    index("readiness_score_category_idx").on(t.category),
    index("readiness_score_total_desc_idx").on(t.total.desc()),
  ],
);

export const readinessSnapshot = pgTable(
  "readiness_snapshot",
  {
    id: idColumn(),
    label: text("label").notNull(),
    status: text("status").notNull().default("running"),
    takenAt: timestamptz("taken_at"),
    takenBy: uuid("taken_by")
      .notNull()
      .references(() => user.id),
    configVersionId: uuid("config_version_id")
      .notNull()
      .references(() => scoringConfigVersion.id),
    note: text("note"),
    hiddenAt: timestamptz("hidden_at"),
    hiddenBy: uuid("hidden_by").references(() => user.id),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("readiness_snapshot_label_key").on(t.label),
    index("readiness_snapshot_taken_at_idx").on(t.takenAt.desc()),
    check("readiness_snapshot_label_check", sql`${t.label} ~ '^[0-9]{4}-Q[1-4]$'`),
    check("readiness_snapshot_status_check", sql`${t.status} IN ('running', 'complete', 'failed')`),
    check("readiness_snapshot_note_length_check", sql`char_length(${t.note}) <= 1000`),
  ],
);

export const readinessSnapshotRow = pgTable(
  "readiness_snapshot_row",
  {
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => readinessSnapshot.id),
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campus.id),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => batch.id),
    sectionId: uuid("section_id").references(() => section.id),
    configVersionId: uuid("config_version_id")
      .notNull()
      .references(() => scoringConfigVersion.id),
    total: numeric("total", { precision: 5, scale: 1 }).notNull(),
    academics: numeric("academics", { precision: 4, scale: 1 }).notNull(),
    dsa: numeric("dsa", { precision: 4, scale: 1 }).notNull(),
    projectsGithub: numeric("projects_github", { precision: 4, scale: 1 }).notNull(),
    openSource: numeric("open_source", { precision: 4, scale: 1 }).notNull(),
    hackathons: numeric("hackathons", { precision: 4, scale: 1 }).notNull(),
    category: text("category").notNull(),
    batchRank: integer("batch_rank"),
    batchSize: integer("batch_size"),
    campusRank: integer("campus_rank"),
    campusSize: integer("campus_size"),
    msotRank: integer("msot_rank"),
    msotSize: integer("msot_size"),
    msotYearRank: integer("msot_year_rank"),
  },
  (t) => [
    primaryKey({ columns: [t.snapshotId, t.studentId] }),
    index("readiness_snapshot_row_cohort_idx").on(t.snapshotId, t.campusId, t.batchId),
    index("readiness_snapshot_row_campus_idx").on(t.campusId, t.snapshotId),
    index("readiness_snapshot_row_category_idx").on(t.snapshotId, t.category),
  ],
);
