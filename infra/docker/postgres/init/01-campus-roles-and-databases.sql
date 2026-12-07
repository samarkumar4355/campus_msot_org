-- Campus MSOT local database roles and databases. LOCAL DEVELOPMENT AND CI ONLY.
--
-- Run automatically by the postgres image on first start (empty data volume), as POSTGRES_USER.
-- Safe to re-run at any time (idempotent), e.g. on an existing volume:
--   docker compose exec db psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 \
--     -f /docker-entrypoint-initdb.d/01-campus-roles-and-databases.sql
--
-- Roles (plan.md §9.11, ADR-0002):
--   campus_owner  owns both databases and every schema object; runs migrations (DATABASE_URL_MIGRATOR).
--   campus_app    least-privilege runtime role (DATABASE_URL): CONNECT plus the DML that migration
--                 0000 grants through default privileges. It cannot run DDL.
-- Passwords come from CAMPUS_OWNER_PASSWORD / CAMPUS_APP_PASSWORD (docker-compose.yml supplies
-- documented dev-only defaults). Production roles are created by the hosting provider's tooling,
-- never by this file.

\getenv owner_password CAMPUS_OWNER_PASSWORD
\getenv app_password CAMPUS_APP_PASSWORD

\if :{?owner_password}
\else
  DO $$ BEGIN RAISE EXCEPTION 'CAMPUS_OWNER_PASSWORD is not set'; END $$;
\endif
\if :{?app_password}
\else
  DO $$ BEGIN RAISE EXCEPTION 'CAMPUS_APP_PASSWORD is not set'; END $$;
\endif

-- Roles ---------------------------------------------------------------------------------------
SELECT 'CREATE ROLE campus_owner'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'campus_owner') \gexec
SELECT 'CREATE ROLE campus_app'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'campus_app') \gexec

SELECT format(
  'ALTER ROLE campus_owner WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'owner_password') \gexec
SELECT format(
  'ALTER ROLE campus_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'app_password') \gexec

-- Databases -----------------------------------------------------------------------------------
SELECT 'CREATE DATABASE campus_msot_dev OWNER campus_owner'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'campus_msot_dev') \gexec
SELECT 'CREATE DATABASE campus_msot_test OWNER campus_owner'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'campus_msot_test') \gexec

ALTER DATABASE campus_msot_dev OWNER TO campus_owner;
ALTER DATABASE campus_msot_test OWNER TO campus_owner;

-- Only the two campus roles (and superusers) may connect.
REVOKE ALL ON DATABASE campus_msot_dev FROM PUBLIC;
REVOKE ALL ON DATABASE campus_msot_test FROM PUBLIC;
GRANT CONNECT ON DATABASE campus_msot_dev TO campus_app;
GRANT CONNECT ON DATABASE campus_msot_test TO campus_app;

-- Schema-level grants, extensions and default privileges live in migration 0000, so that
-- `pnpm db:reset:local && pnpm db:migrate` re-creates them without superuser access.
