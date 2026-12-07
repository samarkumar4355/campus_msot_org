CREATE TABLE "codeforces_cursor" (
	"external_account_id" uuid PRIMARY KEY NOT NULL,
	"last_submission_id" bigint,
	"accepted_problems" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_request_clock" (
	"provider" text PRIMARY KEY NOT NULL,
	"last_started_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "coding_metrics_current" ADD COLUMN "max_rank_title" text;--> statement-breakpoint
ALTER TABLE "coding_metrics_current" ADD COLUMN "last_contest_delta" integer;--> statement-breakpoint
ALTER TABLE "coding_metrics_history" ADD COLUMN "max_rank_title" text;--> statement-breakpoint
ALTER TABLE "coding_metrics_history" ADD COLUMN "last_contest_delta" integer;--> statement-breakpoint
ALTER TABLE "codeforces_cursor" ADD CONSTRAINT "codeforces_cursor_external_account_id_external_account_id_fk" FOREIGN KEY ("external_account_id") REFERENCES "public"."external_account"("id") ON DELETE no action ON UPDATE no action;