-- Additive Interview Practice content foundation. On app rollback, retain these tables and any
-- authored content; local disposable DB recovery uses the guarded `pnpm db:reset:local` command.
CREATE TYPE "public"."practice_content_licence" AS ENUM('original', 'cc-by', 'licensed', 'other');--> statement-breakpoint
CREATE TYPE "public"."practice_content_status" AS ENUM('draft', 'in_review', 'published');--> statement-breakpoint
CREATE TABLE "practice_category" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"parent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "practice_category_slug_key" UNIQUE("slug"),
	CONSTRAINT "practice_category_slug_format_check" CHECK ("practice_category"."slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length("practice_category"."slug") BETWEEN 2 AND 120),
	CONSTRAINT "practice_category_title_check" CHECK (char_length(trim("practice_category"."title")) BETWEEN 1 AND 160),
	CONSTRAINT "practice_category_display_order_check" CHECK ("practice_category"."display_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "practice_content_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"body" jsonb NOT NULL,
	"author_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "practice_content_version_entity_version_key" UNIQUE("entity_type","entity_id","version"),
	CONSTRAINT "practice_content_version_version_check" CHECK ("practice_content_version"."version" > 0),
	CONSTRAINT "practice_content_version_entity_type_check" CHECK (char_length(trim("practice_content_version"."entity_type")) BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE TABLE "practice_topic" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"category_id" uuid NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"body_md" text DEFAULT '' NOT NULL,
	"difficulty" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "practice_content_status" DEFAULT 'draft' NOT NULL,
	"licence" "practice_content_licence",
	"source_note" text,
	"owner_reviewed_at" timestamp with time zone,
	"owner_reviewed_by" uuid,
	"published_version_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "practice_topic_slug_key" UNIQUE("slug"),
	CONSTRAINT "practice_topic_slug_format_check" CHECK ("practice_topic"."slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length("practice_topic"."slug") BETWEEN 2 AND 180),
	CONSTRAINT "practice_topic_title_check" CHECK (char_length(trim("practice_topic"."title")) BETWEEN 1 AND 200),
	CONSTRAINT "practice_topic_summary_check" CHECK (char_length(trim("practice_topic"."summary")) BETWEEN 1 AND 500),
	CONSTRAINT "practice_topic_difficulty_check" CHECK ("practice_topic"."difficulty" IS NULL OR "practice_topic"."difficulty" IN ('easy', 'medium', 'hard')),
	CONSTRAINT "practice_topic_published_review_check" CHECK ("practice_topic"."status" <> 'published' OR (
        "practice_topic"."published_version_id" IS NOT NULL AND
        char_length(trim("practice_topic"."body_md")) > 0 AND
        "practice_topic"."licence" IS NOT NULL AND
        "practice_topic"."source_note" IS NOT NULL AND char_length(trim("practice_topic"."source_note")) > 0 AND
        "practice_topic"."owner_reviewed_at" IS NOT NULL AND
        "practice_topic"."owner_reviewed_by" IS NOT NULL
      )),
	CONSTRAINT "practice_topic_owner_review_pair_check" CHECK (("practice_topic"."owner_reviewed_at" IS NULL) = ("practice_topic"."owner_reviewed_by" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "practice_category" ADD CONSTRAINT "practice_category_parent_id_practice_category_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."practice_category"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "practice_content_version" ADD CONSTRAINT "practice_content_version_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "practice_topic" ADD CONSTRAINT "practice_topic_category_id_practice_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."practice_category"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "practice_topic" ADD CONSTRAINT "practice_topic_owner_reviewed_by_user_id_fk" FOREIGN KEY ("owner_reviewed_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "practice_topic" ADD CONSTRAINT "practice_topic_published_version_id_practice_content_version_id_fk" FOREIGN KEY ("published_version_id") REFERENCES "public"."practice_content_version"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "practice_category_parent_order_idx" ON "practice_category" USING btree ("parent_id","display_order");--> statement-breakpoint
CREATE INDEX "practice_topic_category_status_idx" ON "practice_topic" USING btree ("category_id","status");--> statement-breakpoint
CREATE TRIGGER practice_category_set_updated_at BEFORE UPDATE ON practice_category
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER practice_topic_set_updated_at BEFORE UPDATE ON practice_topic
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
REVOKE UPDATE, DELETE ON practice_content_version FROM campus_app;