CREATE TYPE "public"."manual_stat_submission_status" AS ENUM('pending', 'verified', 'rejected');--> statement-breakpoint
CREATE TABLE "manual_stat_submission" (
	"id" uuid PRIMARY KEY NOT NULL,
	"student_id" uuid NOT NULL,
	"external_account_id" uuid NOT NULL,
	"platform" "external_platform" NOT NULL,
	"payload" jsonb NOT NULL,
	"evidence_url" text NOT NULL,
	"status" "manual_stat_submission_status" DEFAULT 'pending' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manual_stat_submission_platform_check" CHECK ("manual_stat_submission"."platform" IN ('leetcode', 'codechef', 'gfg')),
	CONSTRAINT "manual_stat_submission_payload_check" CHECK (jsonb_typeof("manual_stat_submission"."payload") = 'object' AND "manual_stat_submission"."payload"->>'platform' = "manual_stat_submission"."platform"::text),
	CONSTRAINT "manual_stat_submission_evidence_url_check" CHECK ("manual_stat_submission"."evidence_url" ~ '^https://' AND char_length("manual_stat_submission"."evidence_url") <= 2048),
	CONSTRAINT "manual_stat_submission_review_check" CHECK (("manual_stat_submission"."status" = 'pending' AND "manual_stat_submission"."reviewed_by" IS NULL AND "manual_stat_submission"."reviewed_at" IS NULL AND "manual_stat_submission"."reason" IS NULL) OR ("manual_stat_submission"."status" = 'verified' AND "manual_stat_submission"."reviewed_by" IS NOT NULL AND "manual_stat_submission"."reviewed_at" IS NOT NULL) OR ("manual_stat_submission"."status" = 'rejected' AND "manual_stat_submission"."reviewed_by" IS NOT NULL AND "manual_stat_submission"."reviewed_at" IS NOT NULL AND char_length("manual_stat_submission"."reason") BETWEEN 1 AND 1000))
);
--> statement-breakpoint
ALTER TABLE "manual_stat_submission" ADD CONSTRAINT "manual_stat_submission_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_stat_submission" ADD CONSTRAINT "manual_stat_submission_external_account_id_external_account_id_fk" FOREIGN KEY ("external_account_id") REFERENCES "public"."external_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_stat_submission" ADD CONSTRAINT "manual_stat_submission_reviewed_by_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "manual_stat_submission_pending_student_platform_idx" ON "manual_stat_submission" USING btree ("student_id","platform") WHERE "manual_stat_submission"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "manual_stat_submission_queue_idx" ON "manual_stat_submission" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "manual_stat_submission_account_idx" ON "manual_stat_submission" USING btree ("external_account_id");