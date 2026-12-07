-- 0014 sync state, coding metrics and adapter health (Phase 11, Prompt 11.3; plan.md §9.5, §12.6, §12.7).
-- Expand-only: new types and tables, nothing existing changes. NULL metric = "not available" (never 0).
-- Rollback: DROP TABLE adapter_health, coding_metrics_history, coding_metrics_current, platform_sync_state;
-- DROP TYPE metrics_source, sync_status; (nothing else references them).
CREATE TYPE "public"."metrics_source" AS ENUM('api', 'manual');--> statement-breakpoint
CREATE TYPE "public"."sync_status" AS ENUM('pending_first_sync', 'ok', 'stale', 'fetch_failed', 'not_found', 'private', 'not_available', 'manual_pending', 'manual_verified');--> statement-breakpoint
CREATE TABLE "adapter_health" (
	"platform" "external_platform" PRIMARY KEY NOT NULL,
	"degraded" boolean DEFAULT false NOT NULL,
	"last_canary_at" timestamp with time zone,
	"last_canary_ok_at" timestamp with time zone,
	"failure_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "adapter_health_failure_reason_check" CHECK ("adapter_health"."failure_reason" IS NULL OR "adapter_health"."failure_reason" IN ('not_found', 'rate_limited', 'upstream_error', 'blocked', 'schema_changed', 'unexpected_shape', 'timeout', 'exception')),
	CONSTRAINT "adapter_health_degraded_reason_check" CHECK (NOT "adapter_health"."degraded" OR "adapter_health"."failure_reason" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "coding_metrics_current" (
	"student_id" uuid NOT NULL,
	"platform" "external_platform" NOT NULL,
	"rating" integer,
	"max_rating" integer,
	"rank_title" text,
	"stars" smallint,
	"solved_total" integer,
	"solved_easy" integer,
	"solved_medium" integer,
	"solved_hard" integer,
	"contests_count" integer,
	"global_rank" integer,
	"streak_current" integer,
	"streak_max" integer,
	"problem_points" integer,
	"field_availability" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" "metrics_source" NOT NULL,
	"verified_by" uuid,
	"as_of" timestamp with time zone NOT NULL,
	CONSTRAINT "coding_metrics_current_pkey" PRIMARY KEY("student_id","platform"),
	CONSTRAINT "coding_metrics_current_solved_total_check" CHECK ("coding_metrics_current"."solved_total" IS NULL OR "coding_metrics_current"."solved_total" >= 0),
	CONSTRAINT "coding_metrics_current_solved_easy_check" CHECK ("coding_metrics_current"."solved_easy" IS NULL OR "coding_metrics_current"."solved_easy" >= 0),
	CONSTRAINT "coding_metrics_current_solved_medium_check" CHECK ("coding_metrics_current"."solved_medium" IS NULL OR "coding_metrics_current"."solved_medium" >= 0),
	CONSTRAINT "coding_metrics_current_solved_hard_check" CHECK ("coding_metrics_current"."solved_hard" IS NULL OR "coding_metrics_current"."solved_hard" >= 0),
	CONSTRAINT "coding_metrics_current_contests_count_check" CHECK ("coding_metrics_current"."contests_count" IS NULL OR "coding_metrics_current"."contests_count" >= 0),
	CONSTRAINT "coding_metrics_current_streak_current_check" CHECK ("coding_metrics_current"."streak_current" IS NULL OR "coding_metrics_current"."streak_current" >= 0),
	CONSTRAINT "coding_metrics_current_streak_max_check" CHECK ("coding_metrics_current"."streak_max" IS NULL OR "coding_metrics_current"."streak_max" >= 0),
	CONSTRAINT "coding_metrics_current_problem_points_check" CHECK ("coding_metrics_current"."problem_points" IS NULL OR "coding_metrics_current"."problem_points" >= 0),
	CONSTRAINT "coding_metrics_current_stars_check" CHECK ("coding_metrics_current"."stars" IS NULL OR "coding_metrics_current"."stars" BETWEEN 0 AND 7),
	CONSTRAINT "coding_metrics_current_global_rank_check" CHECK ("coding_metrics_current"."global_rank" IS NULL OR "coding_metrics_current"."global_rank" >= 1),
	CONSTRAINT "coding_metrics_current_verified_by_check" CHECK ("coding_metrics_current"."source" = 'manual' OR "coding_metrics_current"."verified_by" IS NULL),
	CONSTRAINT "coding_metrics_current_field_availability_check" CHECK (jsonb_typeof("coding_metrics_current"."field_availability") = 'object')
);
--> statement-breakpoint
CREATE TABLE "coding_metrics_history" (
	"id" uuid PRIMARY KEY NOT NULL,
	"student_id" uuid NOT NULL,
	"platform" "external_platform" NOT NULL,
	"rating" integer,
	"max_rating" integer,
	"rank_title" text,
	"stars" smallint,
	"solved_total" integer,
	"solved_easy" integer,
	"solved_medium" integer,
	"solved_hard" integer,
	"contests_count" integer,
	"global_rank" integer,
	"streak_current" integer,
	"streak_max" integer,
	"problem_points" integer,
	"field_availability" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" "metrics_source" NOT NULL,
	"verified_by" uuid,
	"as_of" timestamp with time zone NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	CONSTRAINT "coding_metrics_history_solved_total_check" CHECK ("coding_metrics_history"."solved_total" IS NULL OR "coding_metrics_history"."solved_total" >= 0),
	CONSTRAINT "coding_metrics_history_solved_easy_check" CHECK ("coding_metrics_history"."solved_easy" IS NULL OR "coding_metrics_history"."solved_easy" >= 0),
	CONSTRAINT "coding_metrics_history_solved_medium_check" CHECK ("coding_metrics_history"."solved_medium" IS NULL OR "coding_metrics_history"."solved_medium" >= 0),
	CONSTRAINT "coding_metrics_history_solved_hard_check" CHECK ("coding_metrics_history"."solved_hard" IS NULL OR "coding_metrics_history"."solved_hard" >= 0),
	CONSTRAINT "coding_metrics_history_contests_count_check" CHECK ("coding_metrics_history"."contests_count" IS NULL OR "coding_metrics_history"."contests_count" >= 0),
	CONSTRAINT "coding_metrics_history_streak_current_check" CHECK ("coding_metrics_history"."streak_current" IS NULL OR "coding_metrics_history"."streak_current" >= 0),
	CONSTRAINT "coding_metrics_history_streak_max_check" CHECK ("coding_metrics_history"."streak_max" IS NULL OR "coding_metrics_history"."streak_max" >= 0),
	CONSTRAINT "coding_metrics_history_problem_points_check" CHECK ("coding_metrics_history"."problem_points" IS NULL OR "coding_metrics_history"."problem_points" >= 0),
	CONSTRAINT "coding_metrics_history_stars_check" CHECK ("coding_metrics_history"."stars" IS NULL OR "coding_metrics_history"."stars" BETWEEN 0 AND 7),
	CONSTRAINT "coding_metrics_history_global_rank_check" CHECK ("coding_metrics_history"."global_rank" IS NULL OR "coding_metrics_history"."global_rank" >= 1),
	CONSTRAINT "coding_metrics_history_verified_by_check" CHECK ("coding_metrics_history"."source" = 'manual' OR "coding_metrics_history"."verified_by" IS NULL),
	CONSTRAINT "coding_metrics_history_field_availability_check" CHECK (jsonb_typeof("coding_metrics_history"."field_availability") = 'object')
);
--> statement-breakpoint
CREATE TABLE "platform_sync_state" (
	"external_account_id" uuid PRIMARY KEY NOT NULL,
	"status" "sync_status" DEFAULT 'pending_first_sync' NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"next_due_at" timestamp with time zone,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"failure_reason" text,
	"adapter_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_sync_state_failures_check" CHECK ("platform_sync_state"."consecutive_failures" >= 0),
	CONSTRAINT "platform_sync_state_failure_reason_check" CHECK ("platform_sync_state"."failure_reason" IS NULL OR "platform_sync_state"."failure_reason" IN ('not_found', 'rate_limited', 'upstream_error', 'blocked', 'schema_changed'))
);
--> statement-breakpoint
ALTER TABLE "coding_metrics_current" ADD CONSTRAINT "coding_metrics_current_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coding_metrics_current" ADD CONSTRAINT "coding_metrics_current_verified_by_user_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coding_metrics_history" ADD CONSTRAINT "coding_metrics_history_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coding_metrics_history" ADD CONSTRAINT "coding_metrics_history_verified_by_user_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_sync_state" ADD CONSTRAINT "platform_sync_state_external_account_id_external_account_id_fk" FOREIGN KEY ("external_account_id") REFERENCES "public"."external_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coding_metrics_current_rating_idx" ON "coding_metrics_current" USING btree ("platform","rating" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "coding_metrics_current_problem_points_idx" ON "coding_metrics_current" USING btree ("platform","problem_points" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "coding_metrics_current_solved_total_idx" ON "coding_metrics_current" USING btree ("platform","solved_total" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "coding_metrics_history_student_platform_idx" ON "coding_metrics_history" USING btree ("student_id","platform","captured_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "platform_sync_state_status_idx" ON "platform_sync_state" USING btree ("status");--> statement-breakpoint
CREATE INDEX "platform_sync_state_next_due_at_idx" ON "platform_sync_state" USING btree ("next_due_at");--> statement-breakpoint
CREATE TRIGGER platform_sync_state_set_updated_at BEFORE UPDATE ON platform_sync_state
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER adapter_health_set_updated_at BEFORE UPDATE ON adapter_health
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
