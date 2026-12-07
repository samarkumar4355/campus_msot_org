import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { session, user } from "./auth";
import { idColumn, timestamps, timestamptz } from "./columns";
import { externalAccount } from "./platforms";
import { student } from "./students";

export interface OssPolicyRules {
  readonly internalOwnerDenylist: readonly string[];
  readonly excludeOtherStudents: boolean;
  readonly enrolmentWindow: boolean;
}

export const githubOauthState = pgTable(
  "github_oauth_state",
  {
    stateHash: text("state_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => session.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id),
    codeVerifier: text("code_verifier").notNull(),
    returnPath: text("return_path").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
  },
  (t) => [index("github_oauth_state_expiry_idx").on(t.expiresAt)],
);

export const ghOwner = pgTable(
  "gh_owner",
  {
    id: idColumn(),
    githubId: text("github_id").notNull(),
    login: text("login").notNull(),
    type: text("type").$type<"User" | "Organization">().notNull(),
    htmlUrl: text("html_url").notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("gh_owner_github_id_idx").on(t.githubId),
    check("gh_owner_type_check", sql`${t.type} IN ('User', 'Organization')`),
  ],
);

export const ghRepository = pgTable(
  "gh_repository",
  {
    id: idColumn(),
    githubId: text("github_id").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => ghOwner.id),
    fullName: text("full_name").notNull(),
    isFork: boolean("is_fork").notNull(),
    isPrivate: boolean("is_private").notNull().default(false),
    htmlUrl: text("html_url").notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("gh_repository_github_id_idx").on(t.githubId),
    check("gh_repository_public_check", sql`NOT ${t.isPrivate}`),
  ],
);

export type PrDisqualifyReason =
  "self_owned" | "bot" | "excluded_owner" | "spam_label" | "before_window" | "admin_disqualified";

export const ghPullRequest = pgTable(
  "gh_pull_request",
  {
    id: idColumn(),
    githubId: text("github_id").notNull(),
    nodeId: text("node_id").notNull(),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => ghRepository.id),
    externalAccountId: uuid("external_account_id")
      .notNull()
      .references(() => externalAccount.id),
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id),
    authorGithubId: text("author_github_id").notNull(),
    authorLogin: text("author_login").notNull(),
    authorIsBot: boolean("author_is_bot").notNull().default(false),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    htmlUrl: text("html_url").notNull(),
    state: text("state").$type<"open" | "closed">().notNull(),
    mergedAt: timestamptz("merged_at"),
    closedAt: timestamptz("closed_at"),
    ghCreatedAt: timestamptz("gh_created_at").notNull(),
    ghUpdatedAt: timestamptz("gh_updated_at").notNull(),
    isDraft: boolean("is_draft").notNull(),
    labels: jsonb("labels").$type<readonly string[]>().notNull().default([]),
    qualifying: boolean("qualifying").notNull().default(false),
    disqualifyReason: text("disqualify_reason").$type<PrDisqualifyReason>(),
    disqualifiedBy: uuid("disqualified_by").references(() => user.id),
    adminReason: text("admin_reason"),
    lastSyncedAt: timestamptz("last_synced_at").notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("gh_pull_request_github_id_idx").on(t.githubId),
    index("gh_pull_request_student_qualifying_merged_idx").on(
      t.studentId,
      t.qualifying,
      t.mergedAt,
    ),
    index("gh_pull_request_repository_idx").on(t.repositoryId),
    index("gh_pull_request_updated_idx").on(t.ghUpdatedAt),
    check("gh_pull_request_state_check", sql`${t.state} IN ('open', 'closed')`),
    check(
      "gh_pull_request_reason_check",
      sql`${t.disqualifyReason} IS NULL OR ${t.disqualifyReason} IN ('self_owned','bot','excluded_owner','spam_label','before_window','admin_disqualified')`,
    ),
    check(
      "gh_pull_request_override_check",
      sql`(${t.disqualifiedBy} IS NULL AND ${t.adminReason} IS NULL) OR (${t.disqualifiedBy} IS NOT NULL AND char_length(trim(${t.adminReason})) BETWEEN 1 AND 500)`,
    ),
  ],
);

export const ossPolicyVersion = pgTable(
  "oss_policy_version",
  {
    id: idColumn(),
    rules: jsonb("rules").$type<OssPolicyRules>().notNull(),
    active: boolean("active").notNull().default(false),
    createdBy: uuid("created_by").references(() => user.id),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("oss_policy_one_active_idx")
      .on(t.active)
      .where(sql`${t.active}`),
  ],
);

export const ossMetricsCurrent = pgTable(
  "oss_metrics_current",
  {
    studentId: uuid("student_id")
      .primaryKey()
      .references(() => student.id),
    totalQualifying: integer("total_qualifying").notNull(),
    open: integer("open").notNull(),
    merged: integer("merged").notNull(),
    closedUnmerged: integer("closed_unmerged").notNull(),
    reposCount: integer("repos_count").notNull(),
    orgsCount: integer("orgs_count").notNull(),
    mergedExternalVerified: integer("merged_external_verified").notNull(),
    lastPrAt: timestamptz("last_pr_at"),
    asOf: timestamptz("as_of").notNull(),
  },
  (t) => [
    index("oss_metrics_merged_idx").on(t.merged.desc()),
    index("oss_metrics_total_idx").on(t.totalQualifying.desc()),
    index("oss_metrics_open_idx").on(t.open.desc()),
    index("oss_metrics_closed_idx").on(t.closedUnmerged.desc()),
    index("oss_metrics_repos_idx").on(t.reposCount.desc()),
    index("oss_metrics_orgs_idx").on(t.orgsCount.desc()),
    index("oss_metrics_external_verified_idx").on(t.mergedExternalVerified.desc()),
    check(
      "oss_metrics_counts_check",
      sql`${t.totalQualifying} = ${t.open} + ${t.merged} + ${t.closedUnmerged} AND least(${t.open}, ${t.merged}, ${t.closedUnmerged}, ${t.reposCount}, ${t.orgsCount}, ${t.mergedExternalVerified}) >= 0 AND ${t.mergedExternalVerified} <= ${t.merged}`,
    ),
  ],
);

export const githubActivityCurrent = pgTable(
  "github_activity_current",
  {
    studentId: uuid("student_id")
      .primaryKey()
      .references(() => student.id),
    contributions365d: integer("contributions_365d").notNull(),
    restrictedContributions365d: integer("restricted_contributions_365d").notNull(),
    asOf: timestamptz("as_of").notNull(),
  },
  (t) => [
    check(
      "github_activity_counts_check",
      sql`${t.contributions365d} >= 0 AND ${t.restrictedContributions365d} >= 0`,
    ),
  ],
);
