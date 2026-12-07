CREATE TABLE "campus_blog_post" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campus_id" uuid NOT NULL,
	"author_user_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	"body_md" text NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campus_blog_post_slug_key" UNIQUE("slug"),
	CONSTRAINT "campus_blog_post_slug_format_check" CHECK ("campus_blog_post"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "presidents_meeting" (
	"id" uuid PRIMARY KEY NOT NULL,
	"held_on" date NOT NULL,
	"title" text NOT NULL,
	"agenda" text NOT NULL,
	"notes" text,
	"meeting_url" text,
	"campus_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campus_blog_post" ADD CONSTRAINT "campus_blog_post_campus_id_campus_id_fk" FOREIGN KEY ("campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campus_blog_post" ADD CONSTRAINT "campus_blog_post_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presidents_meeting" ADD CONSTRAINT "presidents_meeting_campus_id_campus_id_fk" FOREIGN KEY ("campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presidents_meeting" ADD CONSTRAINT "presidents_meeting_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presidents_meeting" ADD CONSTRAINT "presidents_meeting_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campus_blog_post_published_idx" ON "campus_blog_post" USING btree ("published_at");--> statement-breakpoint
CREATE INDEX "campus_blog_post_campus_idx" ON "campus_blog_post" USING btree ("campus_id","published_at");--> statement-breakpoint
CREATE INDEX "presidents_meeting_held_on_idx" ON "presidents_meeting" USING btree ("held_on");--> statement-breakpoint
CREATE INDEX "presidents_meeting_campus_idx" ON "presidents_meeting" USING btree ("campus_id","held_on");--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON blog_post, campus_blog_post, presidents_meeting TO campus_app;--> statement-breakpoint
CREATE TRIGGER campus_blog_post_set_updated_at BEFORE UPDATE ON campus_blog_post FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER presidents_meeting_set_updated_at BEFORE UPDATE ON presidents_meeting FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
-- Leaderboards are always open to every student across all campuses: the setting is gone.
DELETE FROM "system_setting" WHERE "key" = 'leaderboard.studentScope';--> statement-breakpoint
-- No approval step. A correction in review replaces the item it corrects (as its approval did),
-- every item in review is published, and items sent back become drafts the student can publish.
UPDATE "work_item" SET "archived_at" = now()
  WHERE "id" IN (SELECT "supersedes_id" FROM "work_item"
    WHERE "status" = 'correction_pending' AND "supersedes_id" IS NOT NULL
      AND "deleted_at" IS NULL AND "archived_at" IS NULL)
    AND "status" = 'verified' AND "deleted_at" IS NULL AND "archived_at" IS NULL;--> statement-breakpoint
UPDATE "work_item" SET "status" = 'verified', "verified_at" = now()
  WHERE "status" IN ('pending', 'correction_pending') AND "deleted_at" IS NULL AND "archived_at" IS NULL;--> statement-breakpoint
UPDATE "work_item" SET "status" = 'draft' WHERE "status" = 'rejected' AND "deleted_at" IS NULL;--> statement-breakpoint
-- Projects score on a live link and real users now that there is no mentor review.
UPDATE "scoring_config_version"
  SET "config" = jsonb_set("config", '{projectsGithub,perProject}', '{"mentorRating":0,"liveLink":0.5,"realUsers":0.5}'::jsonb),
    "updated_at" = now()
  WHERE "config" ? 'projectsGithub';--> statement-breakpoint
UPDATE "readiness_score_current" SET "input_hash" = 'pre-no-approvals';