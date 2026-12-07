import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { idColumn, timestamps, timestamptz } from "./columns";
import { student } from "./students";
import { workItem } from "./work";

export const PRODUCT_CATEGORIES = [
  "edtech",
  "devtools",
  "ai_ml",
  "social",
  "productivity",
  "fintech",
  "healthtech",
  "ecommerce",
  "gaming",
  "other",
] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];
export const PRODUCT_STAGES = ["idea", "building", "beta", "launched"] as const;
export type ProductStage = (typeof PRODUCT_STAGES)[number];
export const PRODUCT_STATUSES = ["published", "hidden"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

/**
 * A product a student built and shares with every signed-in member. Published on save: there is no
 * approval step. The owner edits it; the president of the owner's current campus can edit, hide or
 * delete it. The product's campus is always the owner's current campus (no stored copy to drift).
 */
export const product = pgTable(
  "product",
  {
    id: idColumn(),
    ownerStudentId: uuid("owner_student_id")
      .notNull()
      .references(() => student.id),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    tagline: text("tagline").notNull(),
    description: text("description").notNull(),
    category: text("category").$type<ProductCategory>().notNull(),
    stage: text("stage").$type<ProductStage>().notNull(),
    techTags: text("tech_tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    liveUrl: text("live_url"),
    repoUrl: text("repo_url"),
    demoUrl: text("demo_url"),
    /** Object path in the private `product-media` bucket. */
    logoPath: text("logo_path"),
    /** The Project this product was published from, if any (counted once in readiness). */
    sourceWorkItemId: uuid("source_work_item_id").references(() => workItem.id),
    status: text("status").$type<ProductStatus>().notNull().default("published"),
    hiddenAt: timestamptz("hidden_at"),
    hiddenBy: uuid("hidden_by").references(() => user.id),
    deletedAt: timestamptz("deleted_at"),
    ...timestamps(),
  },
  (t) => [
    unique("product_slug_key").on(t.slug),
    uniqueIndex("product_source_work_item_idx")
      .on(t.sourceWorkItemId)
      .where(sql`${t.sourceWorkItemId} IS NOT NULL AND ${t.deletedAt} IS NULL`),
    index("product_owner_idx").on(t.ownerStudentId),
    index("product_created_idx").on(t.createdAt),
    check("product_slug_format_check", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check("product_name_check", sql`char_length(trim(${t.name})) BETWEEN 1 AND 60`),
    check("product_tagline_check", sql`char_length(trim(${t.tagline})) BETWEEN 1 AND 120`),
    check("product_description_check", sql`char_length(trim(${t.description})) BETWEEN 1 AND 4000`),
    check(
      "product_category_check",
      sql`${t.category} IN ('edtech','devtools','ai_ml','social','productivity','fintech','healthtech','ecommerce','gaming','other')`,
    ),
    check("product_stage_check", sql`${t.stage} IN ('idea','building','beta','launched')`),
    check("product_status_check", sql`${t.status} IN ('published','hidden')`),
    check("product_tech_tags_check", sql`cardinality(${t.techTags}) <= 15`),
    check(
      "product_urls_https_check",
      sql`(${t.liveUrl} IS NULL OR ${t.liveUrl} ~ '^https://') AND (${t.repoUrl} IS NULL OR ${t.repoUrl} ~ '^https://') AND (${t.demoUrl} IS NULL OR ${t.demoUrl} ~ '^https://')`,
    ),
  ],
);

/** Up to five screenshots per product, in display order (position 0–4). */
export const productScreenshot = pgTable(
  "product_screenshot",
  {
    id: idColumn(),
    productId: uuid("product_id")
      .notNull()
      .references(() => product.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    position: smallint("position").notNull(),
    ...timestamps(),
  },
  (t) => [
    unique("product_screenshot_position_key").on(t.productId, t.position),
    check("product_screenshot_position_check", sql`${t.position} BETWEEN 0 AND 4`),
  ],
);

/** Team members: registered students from any campus, credited on the product page only. */
export const productMember = pgTable(
  "product_member",
  {
    id: idColumn(),
    productId: uuid("product_id")
      .notNull()
      .references(() => product.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => student.id),
    role: text("role").notNull(),
    ...timestamps(),
  },
  (t) => [
    unique("product_member_student_key").on(t.productId, t.studentId),
    index("product_member_student_idx").on(t.studentId),
    check("product_member_role_check", sql`char_length(trim(${t.role})) BETWEEN 1 AND 60`),
  ],
);
