-- 0004 identity triggers and grants (Phase 4, Prompt 4.2). Hand-written (drizzle-kit --custom):
-- Drizzle cannot express triggers or REVOKE. Runs as campus_owner after 0003_identity_and_auth.
-- Rollback: local `pnpm db:reset:local && pnpm db:migrate`. In production, forward-only: a later
-- migration may DROP TRIGGER or re-GRANT; no data depends on these objects.

-- updated_at for the new tables (function set_updated_at() from migration 0002) ----------------
CREATE TRIGGER user_set_updated_at BEFORE UPDATE ON "user"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER session_set_updated_at BEFORE UPDATE ON session
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER account_set_updated_at BEFORE UPDATE ON account
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER verification_set_updated_at BEFORE UPDATE ON verification
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER two_factor_set_updated_at BEFORE UPDATE ON two_factor
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER role_assignment_set_updated_at BEFORE UPDATE ON role_assignment
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER activation_token_set_updated_at BEFORE UPDATE ON activation_token
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- Grant history is never deleted (plan.md §9.1 "no hard deletes"; revocation sets revoked_at). ---
-- Migration 0000's default privileges granted DELETE to the runtime role; take it back.
REVOKE DELETE, TRUNCATE ON role_assignment FROM campus_app;
