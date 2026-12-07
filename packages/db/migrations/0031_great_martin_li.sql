CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "opportunity" (
	"id" uuid PRIMARY KEY NOT NULL,
	"category" text NOT NULL,
	"subcategory" text,
	"title" text NOT NULL,
	"organiser" text NOT NULL,
	"description_md" text NOT NULL,
	"apply_url" text NOT NULL,
	"source_url" text,
	"source_id" uuid,
	"source_external_id" text,
	"origin" text DEFAULT 'manual' NOT NULL,
	"mode" text,
	"locations" text[] DEFAULT '{}'::text[] NOT NULL,
	"is_paid" boolean,
	"comp_min" numeric(12, 2),
	"comp_max" numeric(12, 2),
	"currency" text,
	"comp_period" text,
	"opens_at" timestamp with time zone,
	"deadline_at" timestamp with time zone,
	"deadline_tz" text NOT NULL,
	"starts_on" date,
	"ends_on" date,
	"publish_status" text DEFAULT 'draft' NOT NULL,
	"elig_years" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"elig_degrees" text[] DEFAULT '{}'::text[] NOT NULL,
	"elig_branches" text[] DEFAULT '{}'::text[] NOT NULL,
	"elig_min_age" integer,
	"elig_max_age" integer,
	"elig_gender" text DEFAULT 'any' NOT NULL,
	"elig_gender_note" text,
	"elig_regions" text[] DEFAULT '{}'::text[] NOT NULL,
	"experience_level" text,
	"skills" text[] DEFAULT '{}'::text[] NOT NULL,
	"required_documents" text[] DEFAULT '{}'::text[] NOT NULL,
	"eligibility_notes" text,
	"contact" text,
	"banner_url" text,
	"owner_scope" text NOT NULL,
	"owner_campus_id" uuid,
	"targets_all" boolean DEFAULT false NOT NULL,
	"dedupe_key" text,
	"source_verified_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"search_vector" "tsvector",
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "opportunity_origin_check" CHECK ("opportunity"."origin" = 'manual'),
	CONSTRAINT "opportunity_category_check" CHECK ("opportunity"."category" IN ('hackathon','fellowship','internship','job','other')),
	CONSTRAINT "opportunity_subcategory_check" CHECK ("opportunity"."subcategory" IS NULL OR "opportunity"."subcategory" IN ('campus_ambassador','workshop','competition','event','community','programme','other')),
	CONSTRAINT "opportunity_mode_check" CHECK ("opportunity"."mode" IS NULL OR "opportunity"."mode" IN ('remote','hybrid','onsite')),
	CONSTRAINT "opportunity_comp_period_check" CHECK ("opportunity"."comp_period" IS NULL OR "opportunity"."comp_period" IN ('hour','month','year','total','stipend_total')),
	CONSTRAINT "opportunity_status_check" CHECK ("opportunity"."publish_status" IN ('draft','published','archived')),
	CONSTRAINT "opportunity_gender_check" CHECK ("opportunity"."elig_gender" IN ('any','women_only','women_and_nonbinary','other')),
	CONSTRAINT "opportunity_gender_note_check" CHECK ("opportunity"."elig_gender" <> 'other' OR nullif(trim("opportunity"."elig_gender_note"), '') IS NOT NULL),
	CONSTRAINT "opportunity_owner_check" CHECK (("opportunity"."owner_scope" = 'campus' AND "opportunity"."owner_campus_id" IS NOT NULL AND "opportunity"."targets_all" = false) OR ("opportunity"."owner_scope" = 'global' AND "opportunity"."owner_campus_id" IS NULL)),
	CONSTRAINT "opportunity_dates_check" CHECK ("opportunity"."deadline_at" IS NULL OR "opportunity"."opens_at" IS NULL OR "opportunity"."deadline_at" >= "opportunity"."opens_at"),
	CONSTRAINT "opportunity_event_dates_check" CHECK ("opportunity"."ends_on" IS NULL OR "opportunity"."starts_on" IS NULL OR "opportunity"."ends_on" >= "opportunity"."starts_on"),
	CONSTRAINT "opportunity_comp_check" CHECK (("opportunity"."comp_min" IS NULL OR "opportunity"."comp_min" >= 0) AND ("opportunity"."comp_max" IS NULL OR "opportunity"."comp_max" >= 0) AND ("opportunity"."comp_min" IS NULL OR "opportunity"."comp_max" IS NULL OR "opportunity"."comp_min" <= "opportunity"."comp_max") AND (("opportunity"."comp_min" IS NULL AND "opportunity"."comp_max" IS NULL) OR nullif(trim("opportunity"."currency"), '') IS NOT NULL)),
	CONSTRAINT "opportunity_age_check" CHECK (("opportunity"."elig_min_age" IS NULL OR "opportunity"."elig_min_age" BETWEEN 14 AND 100) AND ("opportunity"."elig_max_age" IS NULL OR "opportunity"."elig_max_age" BETWEEN 14 AND 100) AND ("opportunity"."elig_min_age" IS NULL OR "opportunity"."elig_max_age" IS NULL OR "opportunity"."elig_min_age" <= "opportunity"."elig_max_age")),
	CONSTRAINT "opportunity_job_fields_check" CHECK ("opportunity"."category" NOT IN ('internship','job') OR ("opportunity"."mode" IS NOT NULL AND "opportunity"."is_paid" IS NOT NULL)),
	CONSTRAINT "opportunity_apply_https_check" CHECK ("opportunity"."apply_url" ~ '^https://[^[:space:]]+$'),
	CONSTRAINT "opportunity_deadline_tz_check" CHECK (nullif(trim("opportunity"."deadline_tz"), '') IS NOT NULL),
	CONSTRAINT "opportunity_title_check" CHECK (char_length(trim("opportunity"."title")) BETWEEN 1 AND 200),
	CONSTRAINT "opportunity_organiser_check" CHECK (char_length(trim("opportunity"."organiser")) BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE TABLE "opportunity_bookmark" (
	"student_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	CONSTRAINT "opportunity_bookmark_student_id_opportunity_id_pk" PRIMARY KEY("student_id","opportunity_id")
);
--> statement-breakpoint
CREATE TABLE "opportunity_target_campus" (
	"opportunity_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	CONSTRAINT "opportunity_target_campus_opportunity_id_campus_id_pk" PRIMARY KEY("opportunity_id","campus_id")
);
--> statement-breakpoint
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_owner_campus_id_campus_id_fk" FOREIGN KEY ("owner_campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_bookmark" ADD CONSTRAINT "opportunity_bookmark_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_bookmark" ADD CONSTRAINT "opportunity_bookmark_opportunity_id_opportunity_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_target_campus" ADD CONSTRAINT "opportunity_target_campus_opportunity_id_opportunity_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_target_campus" ADD CONSTRAINT "opportunity_target_campus_campus_id_campus_id_fk" FOREIGN KEY ("campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "opportunity_status_deadline_idx" ON "opportunity" USING btree ("publish_status","deadline_at");--> statement-breakpoint
CREATE INDEX "opportunity_owner_campus_idx" ON "opportunity" USING btree ("owner_campus_id");--> statement-breakpoint
CREATE INDEX "opportunity_skills_gin_idx" ON "opportunity" USING gin ("skills");--> statement-breakpoint
CREATE INDEX "opportunity_title_trgm_idx" ON "opportunity" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "opportunity_organiser_trgm_idx" ON "opportunity" USING gin ("organiser" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "opportunity_source_external_key" ON "opportunity" USING btree ("source_id","source_external_id") WHERE "opportunity"."source_id" IS NOT NULL AND "opportunity"."source_external_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE opportunity DROP COLUMN search_vector;
--> statement-breakpoint
ALTER TABLE opportunity ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') ||
  setweight(to_tsvector('english'::regconfig, coalesce(organiser, '')), 'B') ||
  setweight(to_tsvector('english'::regconfig, coalesce(description_md, '')), 'C')
) STORED;
--> statement-breakpoint
CREATE INDEX opportunity_search_vector_idx ON opportunity USING gin (search_vector);
--> statement-breakpoint
CREATE TRIGGER opportunity_set_updated_at BEFORE UPDATE ON opportunity
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE FUNCTION validate_opportunity_targets_for_id(item_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE item opportunity%ROWTYPE;
DECLARE target_count integer;
DECLARE own_count integer;
BEGIN
  SELECT * INTO item FROM opportunity WHERE id = item_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT count(*), count(*) FILTER (WHERE campus_id = item.owner_campus_id)
    INTO target_count, own_count FROM opportunity_target_campus WHERE opportunity_id = item.id;
  IF item.owner_scope = 'campus' AND (target_count <> 1 OR own_count <> 1) THEN
    RAISE EXCEPTION 'campus opportunity must target only its owner campus';
  END IF;
  IF item.owner_scope = 'global' AND
     ((item.targets_all AND target_count <> 0) OR (NOT item.targets_all AND target_count = 0)) THEN
    RAISE EXCEPTION 'global opportunity must target campuses or all campuses';
  END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION validate_opportunity_row_targets() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM validate_opportunity_targets_for_id(NEW.id);
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE FUNCTION validate_opportunity_target_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM validate_opportunity_targets_for_id(OLD.opportunity_id);
  ELSE
    PERFORM validate_opportunity_targets_for_id(NEW.opportunity_id);
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER opportunity_targets_after_row
  AFTER INSERT OR UPDATE ON opportunity DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION validate_opportunity_row_targets();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER opportunity_targets_after_target
  AFTER INSERT OR UPDATE OR DELETE ON opportunity_target_campus DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION validate_opportunity_target_change();
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON opportunity, opportunity_target_campus, opportunity_bookmark TO campus_app;
