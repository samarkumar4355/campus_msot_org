import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps, timestamptz } from "./columns";
import { ghPullRequest } from "./github";
import { student } from "./students";
import { campus } from "./tenancy";

export const WORK_KINDS = [
  "project",
  "achievement",
  "certificate",
  "hackathon",
  "oss_evidence",
  "oss_program",
] as const;
export type WorkKind = (typeof WORK_KINDS)[number];
export const WORK_STATUSES = [
  "draft",
  "pending",
  "verified",
  "rejected",
  "correction_pending",
] as const;
export type WorkStatus = (typeof WORK_STATUSES)[number];
export interface ProjectTeamMember {
  readonly name: string;
  readonly role: string;
}

export const workItem = pgTable(
  "work_item",
  {
    id: idColumn(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campus.id),
    kind: text("kind").$type<WorkKind>().notNull(),
    status: text("status").$type<WorkStatus>().notNull().default("draft"),
    version: integer("version").notNull().default(1),
    title: text("title").notNull(),
    submittedAt: timestamptz("submitted_at"),
    verifiedAt: timestamptz("verified_at"),
    supersedesId: uuid("supersedes_id").references((): AnyPgColumn => workItem.id),
    deletedAt: timestamptz("deleted_at"),
    archivedAt: timestamptz("archived_at"),
    ...timestamps(),
  },
  (t) => [
    index("work_item_queue_idx").on(t.campusId, t.status, t.submittedAt),
    index("work_item_student_kind_status_idx").on(t.studentId, t.kind, t.status),
    uniqueIndex("work_item_one_correction_idx")
      .on(t.supersedesId)
      .where(sql`${t.deletedAt} IS NULL AND ${t.archivedAt} IS NULL`),
    check(
      "work_item_kind_check",
      sql`${t.kind} IN ('project','achievement','certificate','hackathon','oss_evidence','oss_program')`,
    ),
    check(
      "work_item_status_check",
      sql`${t.status} IN ('draft','pending','verified','rejected','correction_pending')`,
    ),
    check("work_item_version_check", sql`${t.version} > 0`),
    check("work_item_title_check", sql`char_length(trim(${t.title})) > 0`),
    check("work_item_supersedes_check", sql`${t.supersedesId} IS DISTINCT FROM ${t.id}`),
  ],
);
const itemKey = () =>
  uuid("work_item_id")
    .primaryKey()
    .references(() => workItem.id);
export const project = pgTable(
  "project",
  {
    workItemId: itemKey(),
    shortDesc: text("short_desc").notNull(),
    longDesc: text("long_desc").notNull(),
    category: text("category")
      .$type<"personal" | "group" | "academic" | "client" | "startup" | "other">()
      .notNull(),
    role: text("role").notNull(),
    techTags: text("tech_tags").array().notNull(),
    liveUrl: text("live_url").notNull(),
    repoUrl: text("repo_url"),
    demoVideoUrl: text("demo_video_url"),
    hasRealUsers: boolean("has_real_users").notNull().default(false),
    realUsersEvidence: text("real_users_evidence"),
    team: jsonb("team").$type<readonly ProjectTeamMember[]>().notNull().default([]),
    startedOn: date("started_on"),
    completedOn: date("completed_on"),
  },
  (t) => [
    check("project_live_url_https_check", sql`${t.liveUrl} ~ '^https://'`),
    check("project_short_desc_check", sql`char_length(${t.shortDesc}) <= 160`),
    check("project_long_desc_check", sql`char_length(${t.longDesc}) <= 4000`),
    check("project_tech_tags_check", sql`cardinality(${t.techTags}) <= 15`),
    check(
      "project_category_check",
      sql`${t.category} IN ('personal','group','academic','client','startup','other')`,
    ),
    check(
      "project_dates_check",
      sql`${t.completedOn} IS NULL OR ${t.startedOn} IS NULL OR ${t.completedOn} >= ${t.startedOn}`,
    ),
  ],
);
export const achievement = pgTable("achievement", {
  workItemId: itemKey(),
  description: text("description").notNull(),
  issuer: text("issuer").notNull(),
  eventName: text("event_name").notNull(),
  achievedOn: date("achieved_on").notNull(),
  resultRank: text("result_rank").notNull(),
  category: text("category").notNull(),
  proofUrl: text("proof_url").notNull(),
  relatedUrl: text("related_url"),
});
export const certificate = pgTable("certificate", {
  workItemId: itemKey(),
  issuer: text("issuer").notNull(),
  area: text("area").notNull(),
  grade: text("grade"),
  issuedOn: date("issued_on").notNull(),
  credentialId: text("credential_id"),
  verificationUrl: text("verification_url").notNull(),
});
export const hackathonEntry = pgTable(
  "hackathon_entry",
  {
    workItemId: itemKey(),
    eventName: text("event_name").notNull(),
    organiser: text("organiser").notNull(),
    level: text("level").$type<"college" | "state" | "national" | "international">().notNull(),
    result: text("result").$type<"participant" | "finalist" | "winner">().notNull(),
    eventDate: date("event_date").notNull(),
    proofUrl: text("proof_url").notNull(),
    projectWorkItemId: uuid("project_work_item_id").references(() => project.workItemId),
  },
  (t) => [
    check(
      "hackathon_level_check",
      sql`${t.level} IN ('college','state','national','international')`,
    ),
    check("hackathon_result_check", sql`${t.result} IN ('participant','finalist','winner')`),
  ],
);
export const ossEvidence = pgTable(
  "oss_evidence",
  {
    workItemId: itemKey(),
    prUrl: text("pr_url").notNull(),
    forge: text("forge").$type<"github" | "gitlab" | "other">().notNull(),
    ghPullRequestId: uuid("gh_pull_request_id").references(() => ghPullRequest.id),
  },
  (t) => [check("oss_evidence_forge_check", sql`${t.forge} IN ('github','gitlab','other')`)],
);
export const ossProgram = pgTable(
  "oss_program",
  {
    workItemId: itemKey(),
    program: text("program")
      .$type<"gsoc" | "lfx" | "outreachy" | "mlh_fellowship" | "other">()
      .notNull(),
    year: integer("year").notNull(),
    org: text("org").notNull(),
    proofUrl: text("proof_url").notNull(),
  },
  (t) => [
    check(
      "oss_program_program_check",
      sql`${t.program} IN ('gsoc','lfx','outreachy','mlh_fellowship','other')`,
    ),
  ],
);
export const workReview = pgTable(
  "work_review",
  {
    id: idColumn(),
    workItemId: uuid("work_item_id")
      .notNull()
      .references(() => workItem.id),
    itemVersion: integer("item_version").notNull(),
    reviewerUserId: uuid("reviewer_user_id")
      .notNull()
      .references(() => user.id),
    decision: text("decision").$type<"verified" | "rejected">().notNull(),
    mentorRating: smallint("mentor_rating"),
    liveLinkOk: boolean("live_link_ok"),
    realUsersConfirmed: boolean("real_users_confirmed"),
    certificateChecked: boolean("certificate_checked"),
    studentReason: text("student_reason"),
    privateNote: text("private_note"),
    decidedAt: timestamptz("decided_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("work_review_item_version_idx").on(t.workItemId, t.itemVersion),
    check("work_review_decision_check", sql`${t.decision} IN ('verified','rejected')`),
    check("work_review_rating_check", sql`${t.mentorRating} BETWEEN 1 AND 5`),
    check(
      "work_review_reason_check",
      sql`${t.decision} <> 'rejected' OR (${t.studentReason} IS NOT NULL AND char_length(trim(${t.studentReason})) > 0)`,
    ),
  ],
);
