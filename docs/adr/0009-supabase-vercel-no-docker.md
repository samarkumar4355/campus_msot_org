# ADR-0009: Supabase for database and storage, Vercel for hosting, no Docker

- **Status:** Accepted (owner decision, 2026-12-07)
- **Date:** 2026-12-07
- **Amends:** ADR-0002 (local PostgreSQL in Docker), ADR-0004 (worker image), Phase 25 container
  and backup tooling
- **Refs:** `docs/setup/supabase.md`, `docs/setup/vercel.md`, `.env.example`

## Context

Every contributor needed Docker Desktop to run PostgreSQL and Mailpit locally, and the release path
built container images for an undecided host (OQ-15). That blocked contributors who do not have or
want Docker. The owner decided the product is a web app hosted on Vercel, and that Supabase is the
only storage (database and files).

## Decision

1. **No Docker anywhere developers or users touch it.** Removed: `docker-compose.yml`,
   `compose.production.yml`, `.dockerignore`, both Dockerfiles, `infra/`, the Docker-based backup
   and restore-drill scripts, the image-publishing release workflow and its rollout script, and the
   worker's Docker-only `standalone.mjs`.
2. **Database: Supabase Postgres.** One Supabase project per environment (dev, test, production).
   Each holds one app database owned by `campus_owner`: `campus_msot_dev`, `campus_msot_test`
   (production name chosen at launch). `packages/db/setup/roles-and-database.sql` creates the roles
   and the database; it is the same file CI runs.
3. **Files: Supabase Storage**, through the server-only helper `@campus-msot/core/storage`
   (`@supabase/supabase-js`, service-role key).
4. **Hosting: Vercel** for `apps/web`. The worker (`apps/worker`) stays a plain Node process; where
   it runs is decided before launch (see Open items).
5. **Email in development:** Mailpit installed natively (`brew install mailpit`), so the existing
   email tests keep working unchanged.
6. **CI** keeps GitHub's built-in Postgres and Mailpit service containers. They exist only inside
   GitHub's runners; no developer needs Docker. The image-build and backup-script jobs are removed.

## Why these choices

- **A separate database, not Supabase's default `postgres` database.** The migrations assume
  `campus_owner` owns the database and its `public` schema (migration 0000 revokes `CREATE` from
  `PUBLIC`, creates trusted extensions and sets default privileges; `db:reset:local` drops and
  recreates `public`). In the default database Supabase owns `public` and serves it through its
  Data API. A separate database keeps all migrations unchanged, keeps app tables out of the Data
  API, and keeps the `_dev`/`_test` name rule of the reset guard meaningful. Alternatives rejected:
  a `campus` schema in `postgres` (rewrite of every migration and the Drizzle schema), or the
  default `public` schema (ownership changes in Supabase's schema and a rewritten reset).
- **Reset guard allowlist (`DB_RESET_ALLOWED_PROJECTS`).** Remote databases used to be refused
  outright. Now a destructive command (`db:reset:local`, test truncation, e2e fixtures, perf) also
  accepts a Supabase project whose ref is listed there, and still requires a `_dev`/`_test`
  database name. Production is never listed, and the env loader refuses the variable when
  `NODE_ENV=production`. The ref comes from the host (`db.<ref>.supabase.co`) or from the pooler
  user name (`<role>.<ref>`).
- **Two Supabase projects for dev and test.** Integration tests migrate and truncate their
  database; keeping them in a separate project means a test run can never touch dev data.
- **Pooler modes.** pg-boss (worker, migrations) needs a session, so those use the session pooler
  (port 5432). The web app on Vercel opens many short-lived connections; the transaction pooler
  (port 6543) suits that. The web app only enqueues jobs inside a transaction
  (`transactionQueue`), uses transaction-scoped advisory locks and never session `SET`, so it is
  compatible with transaction pooling.
- **TLS.** node-postgres treats `sslmode=require` as full verification, which fails against
  Supabase's own CA. `sslmode=require&uselibpqcompat=true` gives libpq's meaning (encrypted, not
  verified). Production should verify the server with Supabase's CA certificate (Open items).
- **Mailpit natively** instead of a console logger or a hosted sandbox: zero code change, the
  activation/invite/reset email tests keep running locally and in CI, and no extra account.
- **Supabase backups** replace the Docker-based `pg_dump` + `age` scripts. Supabase runs daily
  backups and offers point-in-time recovery on paid plans; maintaining a parallel backup system
  before launch was not justified.

## Consequences

- Developers need Node, pnpm, Mailpit (native) and the Supabase connection strings; no Docker.
  `psql` is needed once to run the setup SQL (`brew install libpq`).
- Local integration tests and e2e run against the Supabase test/dev projects over the network, so
  they are slower than against a local container. Performance numbers (`pnpm perf`) include that
  network latency and are not comparable with earlier local-container results.
- Supabase's dashboard table editor shows only the default `postgres` database; use any Postgres
  client to browse `campus_msot_*`.
- The rolling-release adapter contract in the old `docs/ops/deploy.md` is replaced by Vercel
  deployments; migrations still run as a separate step with `release-migrate.ts`.
- Historical phase reports in `docs/reports/` still describe the Docker setup. They are kept as
  history and are not instructions.

## Open items (verify when the Supabase projects are created)

1. Supabase's pooler (Supavisor) accepts connections to a non-default database name. If not, use
   the direct connection (`db.<ref>.supabase.co`, IPv6, or the paid IPv4 add-on).
2. Supabase backups and PITR include the extra `campus_msot_*` database.
3. `CREATE EXTENSION citext / pg_trgm` succeeds as `campus_owner` in the new database (both are
   trusted extensions).
4. Where the worker runs in production (any Node host, or a later rewrite to Vercel Cron).
5. Production TLS verification with Supabase's CA certificate.
