# ADR-0002: PostgreSQL with Drizzle ORM

- **Status:** Accepted (schema work starts in Phase 2)
- **Date:** 2026-11-27
- **Refs:** plan.md §7.2, §7.3, §9

## Context

The domain is relational (campus → batch → student → work → review → score → snapshot) and its
invariants are uniqueness and integrity rules: unique `(campus_id, roll_no)`, one active enrolment,
one active admin grant, unique platform handles, PR deduplication. Imports and snapshots need
multi-row transactions. The legacy MongoDB data is seed-only (OQ-16), so switching costs almost nothing.

## Decision

- **PostgreSQL** as the only stateful system: application data, the job queue (pg-boss, ADR-0004) and
  search (`pg_trgm`, `tsvector`). Production: managed Postgres 16+ with point-in-time recovery.
- **Development uses Supabase Postgres** (amended by ADR-0009, 2026-12-07; originally a local
  `postgres:17-alpine` container): a `campus_msot_dev` database in the dev project and a disposable
  `campus_msot_test` database in the test project. CI uses a throwaway PostgreSQL 17 service.
- **Drizzle ORM + drizzle-kit**, with SQL migrations checked into `packages/db` and reviewed like code.
- Separate connection roles: `DATABASE_URL` (least-privilege runtime role `campus_app`: DML only, no
  DDL) and `DATABASE_URL_MIGRATOR` (owner role `campus_owner`, migrations only). Migration 0000 grants
  `campus_app` its DML through default privileges. Production must create roles with these names.
- Driver: `pg` (node-postgres), the driver pg-boss also uses, so the app keeps one Postgres driver.
- Primary keys: UUID v7 generated in the app (`newId()`, `uuid` package), because native `uuidv7()`
  only arrives in PostgreSQL 18.

## Alternatives considered

- **MongoDB (legacy):** possible, but the invariants above are declarative SQL constraints in Postgres
  and would be application code in MongoDB.
- **SQLite/libSQL or local JSON:** no safe concurrent writes, weak fit for multi-process workers and
  ephemeral hosting. JSON is rejected for any real deployment.
- **Prisma:** a reasonable alternative; Drizzle was preferred for SQL-first migrations and easy use of
  partial indexes, check constraints and extensions.

## Consequences

- One database to back up and restore (plan.md §18.3).
- Schema changes follow expand → migrate → contract (G8), each with a rollback note.
- Local resets only through the guarded `pnpm db:reset:local` (Phase 2, G3).
- Production must run Postgres 16 or newer; features are kept compatible with 16.
