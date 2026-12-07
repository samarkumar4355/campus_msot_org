-- Campus MSOT database roles and one app database. Run once per Supabase project (and in CI).
--
-- Run with psql as the project's admin user (Supabase: `postgres`; CI: the service superuser),
-- connected to the default `postgres` database. Safe to re-run (idempotent):
--
--   psql "$ADMIN_DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -v owner_password="$CAMPUS_OWNER_PASSWORD" \
--     -v app_password="$CAMPUS_APP_PASSWORD" \
--     -v database=campus_msot_dev \
--     -f packages/db/setup/roles-and-database.sql
--
-- Why a separate database instead of Supabase's default `postgres` database (ADR-0009):
--   - migrations expect campus_owner to own the database and its `public` schema;
--   - Supabase's Data API only serves the default database, so app tables are never exposed there;
--   - `pnpm db:reset:local` can then only touch a database named *_dev or *_test.
--
-- Roles (plan.md §9.11, ADR-0002):
--   campus_owner  owns the app database and every schema object; runs migrations
--                 (DATABASE_URL_MIGRATOR).
--   campus_app    least-privilege runtime role (DATABASE_URL): CONNECT plus the DML that
--                 migration 0000 grants through default privileges. It cannot run DDL.
-- New roles get PostgreSQL's defaults: no superuser, no createdb, no createrole.

\if :{?owner_password}
\else
  DO $$ BEGIN RAISE EXCEPTION 'pass -v owner_password=...'; END $$;
\endif
\if :{?app_password}
\else
  DO $$ BEGIN RAISE EXCEPTION 'pass -v app_password=...'; END $$;
\endif
\if :{?database}
\else
  DO $$ BEGIN RAISE EXCEPTION 'pass -v database=campus_msot_dev (or campus_msot_test)'; END $$;
\endif

SELECT :'database' ~ '^[a-z0-9_]+_(dev|test)$' AS disposable_name \gset
\if :disposable_name
\else
  DO $$ BEGIN RAISE EXCEPTION 'database name must end in _dev or _test'; END $$;
\endif

-- Roles ---------------------------------------------------------------------------------------
SELECT format('CREATE ROLE campus_owner LOGIN PASSWORD %L', :'owner_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'campus_owner') \gexec
SELECT format('CREATE ROLE campus_app LOGIN PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'campus_app') \gexec

SELECT format('ALTER ROLE campus_owner PASSWORD %L', :'owner_password') \gexec
SELECT format('ALTER ROLE campus_app PASSWORD %L', :'app_password') \gexec

-- On Supabase the admin user is not a superuser: it must be a member of campus_owner to create a
-- database owned by it.
GRANT campus_owner TO CURRENT_USER;

-- Database ------------------------------------------------------------------------------------
SELECT format('CREATE DATABASE %I OWNER campus_owner', :'database')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'database') \gexec

SELECT format('ALTER DATABASE %I OWNER TO campus_owner', :'database') \gexec

-- Only the two campus roles (and the admin) may connect.
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'database') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO campus_app', :'database') \gexec

-- Schema-level grants, extensions and default privileges live in migration 0000, so that
-- `pnpm db:reset:local && pnpm db:migrate` re-creates them without admin access.
