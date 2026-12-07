DROP INDEX "oss_metrics_merged_idx";--> statement-breakpoint
DROP INDEX "oss_metrics_total_idx";--> statement-breakpoint
DROP INDEX "oss_metrics_open_idx";--> statement-breakpoint
DROP INDEX "oss_metrics_closed_idx";--> statement-breakpoint
CREATE INDEX "oss_metrics_repos_idx" ON "oss_metrics_current" USING btree ("repos_count" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "oss_metrics_orgs_idx" ON "oss_metrics_current" USING btree ("orgs_count" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "oss_metrics_external_verified_idx" ON "oss_metrics_current" USING btree ("merged_external_verified" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "oss_metrics_merged_idx" ON "oss_metrics_current" USING btree ("merged" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "oss_metrics_total_idx" ON "oss_metrics_current" USING btree ("total_qualifying" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "oss_metrics_open_idx" ON "oss_metrics_current" USING btree ("open" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "oss_metrics_closed_idx" ON "oss_metrics_current" USING btree ("closed_unmerged" DESC NULLS LAST);--> statement-breakpoint
CREATE TRIGGER gh_owner_set_updated_at BEFORE UPDATE ON gh_owner FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER gh_repository_set_updated_at BEFORE UPDATE ON gh_repository FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER gh_pull_request_set_updated_at BEFORE UPDATE ON gh_pull_request FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER oss_policy_version_set_updated_at BEFORE UPDATE ON oss_policy_version FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
INSERT INTO oss_policy_version (id, rules, active) VALUES ('019f0000-0000-7000-8000-000000000012', '{"internalOwnerDenylist":[],"excludeOtherStudents":false,"enrolmentWindow":false}'::jsonb, true);
