CREATE TABLE "product" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_student_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"tagline" text NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"stage" text NOT NULL,
	"tech_tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"live_url" text,
	"repo_url" text,
	"demo_url" text,
	"logo_path" text,
	"source_work_item_id" uuid,
	"status" text DEFAULT 'published' NOT NULL,
	"hidden_at" timestamp with time zone,
	"hidden_by" uuid,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_slug_key" UNIQUE("slug"),
	CONSTRAINT "product_slug_format_check" CHECK ("product"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "product_name_check" CHECK (char_length(trim("product"."name")) BETWEEN 1 AND 60),
	CONSTRAINT "product_tagline_check" CHECK (char_length(trim("product"."tagline")) BETWEEN 1 AND 120),
	CONSTRAINT "product_description_check" CHECK (char_length(trim("product"."description")) BETWEEN 1 AND 4000),
	CONSTRAINT "product_category_check" CHECK ("product"."category" IN ('edtech','devtools','ai_ml','social','productivity','fintech','healthtech','ecommerce','gaming','other')),
	CONSTRAINT "product_stage_check" CHECK ("product"."stage" IN ('idea','building','beta','launched')),
	CONSTRAINT "product_status_check" CHECK ("product"."status" IN ('published','hidden')),
	CONSTRAINT "product_tech_tags_check" CHECK (cardinality("product"."tech_tags") <= 15),
	CONSTRAINT "product_urls_https_check" CHECK (("product"."live_url" IS NULL OR "product"."live_url" ~ '^https://') AND ("product"."repo_url" IS NULL OR "product"."repo_url" ~ '^https://') AND ("product"."demo_url" IS NULL OR "product"."demo_url" ~ '^https://'))
);
--> statement-breakpoint
CREATE TABLE "product_member" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_member_student_key" UNIQUE("product_id","student_id"),
	CONSTRAINT "product_member_role_check" CHECK (char_length(trim("product_member"."role")) BETWEEN 1 AND 60)
);
--> statement-breakpoint
CREATE TABLE "product_screenshot" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid NOT NULL,
	"path" text NOT NULL,
	"position" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_screenshot_position_key" UNIQUE("product_id","position"),
	CONSTRAINT "product_screenshot_position_check" CHECK ("product_screenshot"."position" BETWEEN 0 AND 4)
);
--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_owner_student_id_student_id_fk" FOREIGN KEY ("owner_student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_source_work_item_id_work_item_id_fk" FOREIGN KEY ("source_work_item_id") REFERENCES "public"."work_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_hidden_by_user_id_fk" FOREIGN KEY ("hidden_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_member" ADD CONSTRAINT "product_member_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_member" ADD CONSTRAINT "product_member_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_screenshot" ADD CONSTRAINT "product_screenshot_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_source_work_item_idx" ON "product" USING btree ("source_work_item_id") WHERE "product"."source_work_item_id" IS NOT NULL AND "product"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "product_owner_idx" ON "product" USING btree ("owner_student_id");--> statement-breakpoint
CREATE INDEX "product_created_idx" ON "product" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "product_member_student_idx" ON "product_member" USING btree ("student_id");--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON product, product_screenshot, product_member TO campus_app;--> statement-breakpoint
CREATE TRIGGER product_set_updated_at BEFORE UPDATE ON product FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER product_screenshot_set_updated_at BEFORE UPDATE ON product_screenshot FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER product_member_set_updated_at BEFORE UPDATE ON product_member FOR EACH ROW EXECUTE FUNCTION set_updated_at();
