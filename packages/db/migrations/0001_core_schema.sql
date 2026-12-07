CREATE TYPE "public"."batch_status" AS ENUM('active', 'graduated', 'archived');--> statement-breakpoint
CREATE TYPE "public"."campus_status" AS ENUM('active', 'inactive', 'archived');--> statement-breakpoint
CREATE TYPE "public"."email_domain_kind" AS ENUM('student', 'staff');--> statement-breakpoint
CREATE TYPE "public"."enrolment_reason" AS ENUM('admission', 'section_change', 'transfer', 'repeat');--> statement-breakpoint
CREATE TYPE "public"."external_platform" AS ENUM('github', 'leetcode', 'codeforces', 'codechef', 'gfg', 'hackerrank');--> statement-breakpoint
CREATE TYPE "public"."field_audience" AS ENUM('members', 'campus_admin', 'super_admin');--> statement-breakpoint
CREATE TYPE "public"."student_status" AS ENUM('invited', 'active', 'inactive', 'graduated', 'transferred');--> statement-breakpoint
CREATE TABLE "academic_session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"is_current" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "academic_session_label_key" UNIQUE("label"),
	CONSTRAINT "academic_session_dates_check" CHECK ("academic_session"."ends_on" > "academic_session"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "allowed_email_domain" (
	"id" uuid PRIMARY KEY NOT NULL,
	"domain" "citext" NOT NULL,
	"kind" "email_domain_kind" NOT NULL,
	"campus_hint_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "allowed_email_domain_domain_kind_key" UNIQUE("domain","kind"),
	CONSTRAINT "allowed_email_domain_format_check" CHECK (("allowed_email_domain"."domain")::text ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$')
);
--> statement-breakpoint
CREATE TABLE "batch" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campus_id" uuid NOT NULL,
	"program_id" uuid,
	"start_year" smallint NOT NULL,
	"end_year" smallint NOT NULL,
	"label" text NOT NULL,
	"status" "batch_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "batch_campus_program_start_year_key" UNIQUE NULLS NOT DISTINCT("campus_id","program_id","start_year"),
	CONSTRAINT "batch_years_check" CHECK ("batch"."end_year" > "batch"."start_year"),
	CONSTRAINT "batch_start_year_range_check" CHECK ("batch"."start_year" BETWEEN 2000 AND 2100)
);
--> statement-breakpoint
CREATE TABLE "batch_session_year" (
	"batch_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"year_of_study" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "batch_session_year_pkey" PRIMARY KEY("batch_id","session_id"),
	CONSTRAINT "batch_session_year_year_check" CHECK ("batch_session_year"."year_of_study" BETWEEN 1 AND 6)
);
--> statement-breakpoint
CREATE TABLE "campus" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" "citext" NOT NULL,
	"name" text NOT NULL,
	"display_label" text,
	"city" text,
	"state" text,
	"description" text,
	"status" "campus_status" DEFAULT 'active' NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campus_slug_key" UNIQUE("slug"),
	CONSTRAINT "campus_slug_format_check" CHECK (("campus"."slug")::text ~ '^[a-z0-9-]{2,40}$'),
	CONSTRAINT "campus_name_length_check" CHECK (char_length("campus"."name") BETWEEN 1 AND 120),
	CONSTRAINT "campus_settings_object_check" CHECK (jsonb_typeof("campus"."settings") = 'object')
);
--> statement-breakpoint
CREATE TABLE "program" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"duration_years" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "program_code_key" UNIQUE("code"),
	CONSTRAINT "program_duration_years_check" CHECK ("program"."duration_years" BETWEEN 1 AND 6)
);
--> statement-breakpoint
CREATE TABLE "section" (
	"id" uuid PRIMARY KEY NOT NULL,
	"batch_id" uuid NOT NULL,
	"code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "section_batch_code_key" UNIQUE("batch_id","code"),
	CONSTRAINT "section_code_length_check" CHECK (char_length("section"."code") BETWEEN 1 AND 16)
);
--> statement-breakpoint
CREATE TABLE "system_setting" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "system_setting_key_format_check" CHECK ("system_setting"."key" ~ '^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$')
);
--> statement-breakpoint
CREATE TABLE "enrolment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"student_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"section_id" uuid,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"is_active" boolean DEFAULT true NOT NULL,
	"reason" "enrolment_reason" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enrolment_dates_check" CHECK ("enrolment"."ends_on" IS NULL OR "enrolment"."ends_on" >= "enrolment"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "field_visibility_override" (
	"id" uuid PRIMARY KEY NOT NULL,
	"student_id" uuid NOT NULL,
	"field_key" text NOT NULL,
	"audience" "field_audience" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_visibility_override_student_field_key" UNIQUE("student_id","field_key"),
	CONSTRAINT "field_visibility_override_field_key_format_check" CHECK ("field_visibility_override"."field_key" ~ '^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$')
);
--> statement-breakpoint
CREATE TABLE "student" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campus_id" uuid NOT NULL,
	"roll_no" "citext" NOT NULL,
	"full_name" text NOT NULL,
	"official_email" "citext" NOT NULL,
	"phone" text,
	"status" "student_status" DEFAULT 'invited' NOT NULL,
	"activated_at" timestamp with time zone,
	"deactivated_at" timestamp with time zone,
	"deactivation_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_campus_roll_no_key" UNIQUE("campus_id","roll_no"),
	CONSTRAINT "student_official_email_key" UNIQUE("official_email"),
	CONSTRAINT "student_roll_no_length_check" CHECK (char_length("student"."roll_no") BETWEEN 1 AND 40),
	CONSTRAINT "student_full_name_length_check" CHECK (char_length("student"."full_name") BETWEEN 1 AND 200),
	CONSTRAINT "student_official_email_format_check" CHECK (("student"."official_email")::text ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
	CONSTRAINT "student_phone_length_check" CHECK (char_length("student"."phone") <= 32)
);
--> statement-breakpoint
CREATE TABLE "student_profile" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"bio" text,
	"skills" text[] DEFAULT '{}'::text[] NOT NULL,
	"interests" text[] DEFAULT '{}'::text[] NOT NULL,
	"track" text,
	"github_url" text,
	"linkedin_url" text,
	"resume_url" text,
	"portfolio_url" text,
	"other_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"share_resume_with_members" boolean DEFAULT false NOT NULL,
	"profile_completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_profile_bio_length_check" CHECK (char_length("student_profile"."bio") <= 600),
	CONSTRAINT "student_profile_skills_count_check" CHECK (cardinality("student_profile"."skills") <= 30),
	CONSTRAINT "student_profile_other_links_check" CHECK (jsonb_typeof("student_profile"."other_links") = 'array' AND jsonb_array_length("student_profile"."other_links") <= 5),
	CONSTRAINT "student_profile_github_url_check" CHECK ("github_url" ~ '^https://' AND char_length("github_url") <= 2048),
	CONSTRAINT "student_profile_linkedin_url_check" CHECK ("linkedin_url" ~ '^https://' AND char_length("linkedin_url") <= 2048),
	CONSTRAINT "student_profile_resume_url_check" CHECK ("resume_url" ~ '^https://' AND char_length("resume_url") <= 2048),
	CONSTRAINT "student_profile_portfolio_url_check" CHECK ("portfolio_url" ~ '^https://' AND char_length("portfolio_url") <= 2048)
);
--> statement-breakpoint
CREATE TABLE "external_account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"student_id" uuid NOT NULL,
	"platform" "external_platform" NOT NULL,
	"handle" text NOT NULL,
	"handle_normalized" "citext" NOT NULL,
	"profile_url" text NOT NULL,
	"platform_user_id" text,
	"ownership_verified_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_account_handle_length_check" CHECK (char_length("external_account"."handle") BETWEEN 1 AND 100 AND char_length("external_account"."handle_normalized") BETWEEN 1 AND 100),
	CONSTRAINT "external_account_profile_url_check" CHECK ("external_account"."profile_url" ~ '^https://' AND char_length("external_account"."profile_url") <= 2048)
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_user_id" uuid,
	"actor_roles" text[] DEFAULT '{}'::text[] NOT NULL,
	"campus_id" uuid,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"before" jsonb,
	"after" jsonb,
	"meta" jsonb,
	"ip_hash" text,
	"user_agent" text,
	"request_id" text
);
--> statement-breakpoint
ALTER TABLE "allowed_email_domain" ADD CONSTRAINT "allowed_email_domain_campus_hint_id_campus_id_fk" FOREIGN KEY ("campus_hint_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch" ADD CONSTRAINT "batch_campus_id_campus_id_fk" FOREIGN KEY ("campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch" ADD CONSTRAINT "batch_program_id_program_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."program"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_session_year" ADD CONSTRAINT "batch_session_year_batch_id_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_session_year" ADD CONSTRAINT "batch_session_year_session_id_academic_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."academic_session"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section" ADD CONSTRAINT "section_batch_id_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrolment" ADD CONSTRAINT "enrolment_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrolment" ADD CONSTRAINT "enrolment_batch_id_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrolment" ADD CONSTRAINT "enrolment_section_id_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."section"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_visibility_override" ADD CONSTRAINT "field_visibility_override_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student" ADD CONSTRAINT "student_campus_id_campus_id_fk" FOREIGN KEY ("campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_profile" ADD CONSTRAINT "student_profile_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_account" ADD CONSTRAINT "external_account_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "academic_session_one_current_idx" ON "academic_session" USING btree ("is_current") WHERE "academic_session"."is_current";--> statement-breakpoint
CREATE INDEX "allowed_email_domain_campus_hint_id_idx" ON "allowed_email_domain" USING btree ("campus_hint_id");--> statement-breakpoint
CREATE INDEX "batch_program_id_idx" ON "batch" USING btree ("program_id");--> statement-breakpoint
CREATE INDEX "batch_session_year_session_id_idx" ON "batch_session_year" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "enrolment_one_active_per_student_idx" ON "enrolment" USING btree ("student_id") WHERE "enrolment"."is_active";--> statement-breakpoint
CREATE INDEX "enrolment_student_id_starts_on_idx" ON "enrolment" USING btree ("student_id","starts_on");--> statement-breakpoint
CREATE INDEX "enrolment_batch_id_idx" ON "enrolment" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "enrolment_section_id_idx" ON "enrolment" USING btree ("section_id");--> statement-breakpoint
CREATE INDEX "student_campus_status_idx" ON "student" USING btree ("campus_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "external_account_platform_handle_active_idx" ON "external_account" USING btree ("platform","handle_normalized") WHERE "external_account"."active";--> statement-breakpoint
CREATE UNIQUE INDEX "external_account_student_platform_active_idx" ON "external_account" USING btree ("student_id","platform") WHERE "external_account"."active";--> statement-breakpoint
CREATE INDEX "external_account_student_id_idx" ON "external_account" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "audit_log_campus_id_at_idx" ON "audit_log" USING btree ("campus_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" USING btree ("entity_type","entity_id");