CREATE TABLE "readiness_score_current" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"config_version_id" uuid NOT NULL,
	"total" numeric(5, 1) NOT NULL,
	"academics" numeric(4, 1) NOT NULL,
	"dsa" numeric(4, 1) NOT NULL,
	"projects_github" numeric(4, 1) NOT NULL,
	"cs_fundamentals" numeric(4, 1) NOT NULL,
	"open_source" numeric(4, 1) NOT NULL,
	"hackathons" numeric(4, 1) NOT NULL,
	"communication_aptitude" numeric(4, 1) NOT NULL,
	"category" text NOT NULL,
	"explanation" jsonb NOT NULL,
	"batch_rank" integer,
	"batch_size" integer,
	"campus_rank" integer,
	"campus_size" integer,
	"msot_rank" integer,
	"msot_size" integer,
	"msot_year_rank" integer,
	"input_hash" text NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "readiness_score_current" ADD CONSTRAINT "readiness_score_current_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "readiness_score_current" ADD CONSTRAINT "readiness_score_current_config_version_id_scoring_config_version_id_fk" FOREIGN KEY ("config_version_id") REFERENCES "public"."scoring_config_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "readiness_score_category_idx" ON "readiness_score_current" USING btree ("category");--> statement-breakpoint
CREATE INDEX "readiness_score_total_desc_idx" ON "readiness_score_current" USING btree ("total" DESC NULLS LAST);