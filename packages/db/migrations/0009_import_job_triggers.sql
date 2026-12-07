-- 0009 import_job triggers (Phase 9, Prompt 9.2). Hand-written (drizzle-kit --custom):
-- Drizzle cannot express triggers. Runs as campus_owner after 0008_import_jobs.
-- Rollback: local `pnpm db:reset:local && pnpm db:migrate`. In production, forward-only: a later
-- migration may DROP TRIGGER; no data depends on these triggers.

-- updated_at for import_job and import_job_row (function set_updated_at() from migration 0002) ---
CREATE TRIGGER import_job_set_updated_at BEFORE UPDATE ON import_job
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER import_job_row_set_updated_at BEFORE UPDATE ON import_job_row
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
