-- Recovery: retain the additive heartbeat table and expanded outcome constraint on application rollback.
-- Drain queued email jobs before reverting queue-aware code; never relabel queued rows as sent.
CREATE TABLE "worker_heartbeat" (
	"id" text PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"stopped_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "import_job_row" DROP CONSTRAINT "import_job_row_activation_outcome_check";--> statement-breakpoint
ALTER TABLE "import_job_row" ADD CONSTRAINT "import_job_row_activation_outcome_check" CHECK ("import_job_row"."activation_outcome" IS NULL OR "import_job_row"."activation_outcome" IN ('queued', 'sent', 'failed', 'rate_limited', 'skipped'));