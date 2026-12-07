-- 0000 extensions and privileges (Phase 2, Prompt 2.2). Hand-written (drizzle-kit --custom).
-- Runs as campus_owner (DATABASE_URL_MIGRATOR), which owns the database and the public schema.
-- Rollback: `pnpm db:reset:local` on local databases. In production this migration is never rolled
-- back; extensions and grants are only ever added by later migrations (expand → migrate → contract).

-- citext: case-insensitive emails, domains, slugs, handles (plan.md §9.1).
-- pg_trgm: trigram search for the directory and opportunities (plan.md §7.2).
-- Both are "trusted" extensions (PostgreSQL 13+), so the database owner can create them.
CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
--> statement-breakpoint

-- Nobody but the owner creates objects in public (PostgreSQL 15+ default; stated explicitly).
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO campus_app;
--> statement-breakpoint

-- Runtime role: DML on every table campus_owner creates from now on. No TRUNCATE, REFERENCES or
-- TRIGGER, and no DDL (campus_app owns nothing and has no CREATE privilege). Tables that must be
-- append-only (audit_log) REVOKE UPDATE and DELETE in their own migration.
ALTER DEFAULT PRIVILEGES FOR ROLE campus_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO campus_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE campus_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO campus_app;
