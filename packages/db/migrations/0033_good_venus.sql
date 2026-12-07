ALTER TABLE "opportunity" ADD COLUMN "lifecycle_status" text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "opportunity" ADD COLUMN "needs_review" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_lifecycle_status_check" CHECK ("opportunity"."lifecycle_status" IN ('upcoming','open','closing_soon','closed'));--> statement-breakpoint
INSERT INTO "system_setting" ("key", "value", "updated_by", "created_at", "updated_at")
SELECT 'opportunities.autoArchiveDays', "value", "updated_by", "created_at", "updated_at"
FROM "system_setting" WHERE "key" = 'opportunities.autoArchiveAfterDeadlineDays'
ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
DELETE FROM "system_setting" WHERE "key" = 'opportunities.autoArchiveAfterDeadlineDays';
