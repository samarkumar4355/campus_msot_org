# Campus MSOT

The single web portal for every Mirai School of Technology campus: a member portal for verified
students, a Campus Admin console, a Mirai HQ console and public pages.

> **Status:** under construction. The repository is being built phase by phase. See
> [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) for what exists today, [`plan.md`](plan.md)
> for the technical plan and [`prompts.md`](prompts.md) for the build phases.

## Prerequisites

| Tool    | Version                                               | Notes                                                                                                            |
| ------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Node.js | 24 (see `.nvmrc`); the app and worker require ≥ 22.12 | pnpm 11 needs Node ≥ 22 to run, so use Node 24 for development.                                                  |
| pnpm    | 11.24.0 (pinned in `package.json` `packageManager`)   | Enable with `corepack enable`; corepack then uses the pinned version automatically.                              |
| Mailpit | latest (`brew install mailpit`)                       | Local email inbox for activation/invite/reset mails and their tests. Run `mailpit`; UI at http://localhost:8025. |
| psql    | any recent client (`brew install libpq`)              | Only for the one-time Supabase setup SQL and ad-hoc queries.                                                     |

No Docker is needed. Database and file storage are on Supabase, and the web app is hosted on Vercel
([ADR-0009](docs/adr/0009-supabase-vercel-no-docker.md)).

## Getting started

```sh
corepack enable
pnpm install
cp .env.example .env          # then fill in the Supabase values: docs/setup/supabase.md
mailpit                       # in a separate terminal: local email inbox
pnpm db:migrate               # apply SQL migrations to campus_msot_dev (as campus_owner)
pnpm db:seed:dev              # DEMO data for local development (idempotent)
pnpm exec playwright install chromium   # once, for pnpm e2e
pnpm dev                      # web on http://localhost:3000, worker heartbeat in the same terminal
```

Mailpit's inbox is at http://localhost:8025. `GET /api/health` returns `{ status, version, time }`.

### Database (Supabase)

Each Supabase project holds one app database, created once by
`packages/db/setup/roles-and-database.sql` (steps: [docs/setup/supabase.md](docs/setup/supabase.md)):

| Project            | Database           | Used for                        |
| ------------------ | ------------------ | ------------------------------- |
| `campus-msot-dev`  | `campus_msot_dev`  | `pnpm dev`, seeds, e2e, perf    |
| `campus-msot-test` | `campus_msot_test` | integration tests (`pnpm test`) |

| Role           | Used by                                          | Rights                                               |
| -------------- | ------------------------------------------------ | ---------------------------------------------------- |
| `campus_owner` | `DATABASE_URL_MIGRATOR`: migrations, local reset | Owns the app database and all tables                 |
| `campus_app`   | `DATABASE_URL`: the running app, seeds, tests    | `CONNECT` plus DML granted by migrations; **no DDL** |

Why a separate database instead of Supabase's default `postgres` database: the migrations need
`campus_owner` to own the database and its `public` schema, and app tables then stay out of
Supabase's auto-generated Data API (ADR-0009).

Destructive commands (`pnpm db:reset:local`, test truncation, e2e fixtures, `pnpm perf`) only run
against loopback or a Supabase project listed in `DB_RESET_ALLOWED_PROJECTS`, and only on a database
whose name ends in `_dev` or `_test`.

Integration tests (`*.int.test.ts`, part of `pnpm test`) use `campus_msot_test` through
`TEST_DATABASE_URL` (campus_app) and `TEST_DATABASE_URL_MIGRATOR` (campus_owner). The Vitest global
setup migrates it once per run; each test wraps its work in `withRollback` from
`@campus-msot/db/test-harness`. Tests that send email also need `mailpit` running.

### File storage (Supabase Storage)

Server code uploads and signs files through `@campus-msot/core/storage` with `SUPABASE_URL` and the
server-only `SUPABASE_SERVICE_ROLE_KEY`. Authorize the viewer first and build object paths on the
server; keep buckets private and serve signed URLs unless files are meant to be public.

### Hosting (Vercel)

The web app deploys to Vercel with root directory `apps/web`; migrations run as a separate step.
The worker is a long-running Node process and does not run on Vercel; its host is still to be
chosen. Details: [docs/setup/vercel.md](docs/setup/vercel.md).

### Worker and queues

Run `pnpm db:migrate` before starting the worker. It applies the application migrations and the
pinned pg-boss schema as `campus_owner`, then grants DML access to `campus_app`. Neither the web
process nor the worker needs the owner connection. The guarded local reset also clears queue storage.

`pnpm dev` starts the web app and worker together. For the compiled worker use `pnpm -F worker build`
then `pnpm -F worker start`. SIGINT/SIGTERM drain work before closing connections. Heartbeats update
every 15 seconds; HQ shows an overdue heartbeat after 45 seconds.

Bulk import activation emails enqueue one `email.send` job per row (up to 500 per request).
The report distinguishes queued, sent, failed, rate-limited and skipped outcomes. Refresh the import
report to see delivery progress. Jobs use keyed duplicate prevention and four retries after the initial
attempt, with exponential backoff starting at 30 seconds and capped at 30 minutes. A recorded success
is not sent again. SMTP is an external side effect: a crash after acceptance but before the database
commit can still cause a duplicate on retry.

Super Admins can inspect queues, workers, recent runs and failures at `/hq/jobs`; re-running a failed
job is audited and grants one additional attempt through pg-boss. Cron schedules use Asia/Kolkata.

### GitHub and Open Source Tracker

Use a dedicated no-scope OAuth App for ownership and a separate public-read sync credential. Put
`GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` and either `GITHUB_SYNC_TOKEN` or all three
`GITHUB_APP_*` inputs only in local `.env` or environment secrets. The callback is
`${APP_BASE_URL}/api/v1/integrations/github/callback` (local owner flow: port 3000).
[Setup per environment and live audit evidence](docs/reports/phase-12-prompt-12.6.md).

Run migrations 0016–0018 before starting the worker. `sync.github.student` performs daily incremental
syncs, with first sync on link/verification and audited manual resync. GitHub requests share a
PostgreSQL 2.2-second clock; `canary.github` runs at 06:45 IST. `oss.reclassify` follows audited HQ
policy activation. Student `/app/open-source` summaries are cohort scoped, full detail is own-only,
`/admin/open-source` is campus scoped, and `/hq/open-source` spans campuses. HQ policy is at
`/hq/settings/oss`. Admins/HQ can disqualify PRs with student-visible reasons; the existing export
framework provides `oss.leaderboard` and `oss.prs` CSVs to authorized admins.

Only public PR metadata is synced. Restricted contributions appear separately, and unsynced data
stays unavailable. No OAuth access token is persisted. Readiness consumes the metrics in Phase 16;
this phase does not implement scoring or directory features.

### Codeforces

Codeforces uses the official public API without credentials. Run `pnpm db:migrate` before the
updated worker: migration 0015 adds incremental submission cursors, a shared provider request clock,
max rank titles and last contest deltas. `sync.codeforces.batch` runs every 12 hours; per-account
detail jobs fetch rating history and submissions; `canary.codeforces` checks all three methods for
`MikeMirzayanov` daily at
06:30 IST. Web validation, workers and retries share a PostgreSQL limiter (at least two seconds
between requests). Link validation accepts a three-second timeout as pending sync.

Students see their own stats and data state on `/app/me/profile`, with up to three resync requests
per rolling hour. Campus admins can request up to ten per rolling hour across their campus's
students from the student detail page. Both actions are audited. Failed refreshes keep the last good
values; changing a handle archives its metrics and starts a fresh cursor.

To refresh the sanitized public contract fixtures deliberately, run:

```sh
pnpm -F @campus-msot/core exec tsx ../integrations/scripts/record-codeforces.ts
pnpm test packages/integrations/src/codeforces/codeforces.test.ts
```

The recorder calls the live API for `tourist` and `MikeMirzayanov`, writes only contract fields,
and exits nonzero on failure. Actual run output and validation evidence are in
[`docs/reports/phase-11-prompt-11.4.md`](docs/reports/phase-11-prompt-11.4.md).

The worker integration tests use Postgres **and Mailpit** (native), a test `BETTER_AUTH_SECRET`, and the
existing `SMTP_*` configuration. Playwright starts the compiled worker and shuts it down with SIGTERM.

## Workspace layout

```
apps/
  web/            Next.js 16 app: UI, Server Actions, route handlers (proxy.ts from Phase 5)
  worker/         Background worker: pg-boss emails, platform syncs, canaries and heartbeat
packages/
  config/         Shared tsconfig, ESLint and Prettier presets, Zod env loader (@campus-msot/config/env)
  core/           Domain logic; structured logger (@campus-msot/core/log)
  db/             Drizzle schema, SQL migrations (migrations/), seeds, test harness (test/),
                  Supabase role/database setup SQL (setup/)
  integrations/   Shared HTTP/state contracts and the official Codeforces adapter
docs/adr/         Architecture decision records
docs/setup/       Supabase and Vercel setup guides
e2e/              Playwright specs
```

## Commands

Commands marked **later** are planned (plan.md §7.4) but do not exist yet; the phase that adds them is
shown.

| Command                                      | Purpose                                                          | Available          |
| -------------------------------------------- | ---------------------------------------------------------------- | ------------------ |
| `pnpm install`                               | Install dependencies                                             | now                |
| `pnpm dev`                                   | Web app and worker together (start `mailpit` first)              | now                |
| `pnpm -F web dev` / `pnpm -F worker dev`     | One app only                                                     | now                |
| `pnpm build`                                 | Production build of web (Next.js) and worker (esbuild bundle)    | now                |
| `pnpm format` / `pnpm format:check`          | Format with Prettier / check formatting                          | now                |
| `pnpm lint`                                  | ESLint over the whole workspace (type-aware)                     | now                |
| `pnpm typecheck`                             | Type-check every package and the root config files               | now                |
| `pnpm test` / `pnpm test:watch`              | Vitest unit + integration tests (integration needs the DB)       | now                |
| `pnpm test path/to/file.test.ts`             | One test file (pnpm 11 passes `--` through, so omit it)          | now                |
| `pnpm e2e`                                   | Playwright: dev server (gallery, axe, 390 px) + production build | now                |
| `pnpm db:generate`                           | Generate a SQL migration from the Drizzle schema (review it!)    | now                |
| `pnpm db:migrate [--test]`                   | Apply pending migrations as campus_owner (`--test`: test DB)     | now                |
| `pnpm db:reset:local [--test]`               | Drop and recreate the schema of an allowed `_dev`/`_test` DB     | now                |
| `pnpm db:seed:dev [--test]`                  | Idempotent DEMO data (`.test` emails), never for production      | now                |
| `pnpm db:seed:prod-bootstrap [--test]`       | Settings defaults only; never users, students or campuses        | now                |
| `pnpm bootstrap:super-admin --email <email>` | Create the first Super Admin (run on the server only)            | **later**: Phase 4 |
| `pnpm test:authz`                            | Generated authorization-matrix tests                             | **later**: Phase 5 |

`pnpm e2e` starts two servers itself: `next dev` on 3100 with `ENABLE_DEV_ROUTES=true` (smoke,
theme, `/dev` gallery axe scans, keyboard paths, screenshots at 390/768/1024/1440 px written to
`test-results/gallery/`) and a production build on 3200 (`/dev/*` must return 404). Locally it runs
`pnpm -F web build` first; CI builds in an earlier step.

**Component gallery.** Set `ENABLE_DEV_ROUTES=true` in `.env` and open
http://localhost:3000/dev/components and `/dev/shells`. It never exists in production builds.

The standard check set run after every change is
`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`; CI
(`.github/workflows/ci.yml`) runs the same, plus the E2E job.

## Conventions

- TypeScript `strict` everywhere, with `noUncheckedIndexedAccess`; shared base in
  `packages/config/tsconfig.base.json`.
- One ESLint pass from the root (`eslint.config.js`) using the shared presets in
  `packages/config/eslint.js` (`base` everywhere, `nextjs` for `apps/web`).
- Unit tests are `*.test.ts` next to the code; integration tests are `*.int.test.ts` (real Postgres).
- Prettier settings live in `packages/config/prettier.js`. `plan.md`, `prompts.md` and the
  Next.js-generated `apps/web/AGENTS.md` are excluded from formatting.
- pnpm 11 blocks dependency install scripts by default. Any package that needs one must be approved
  explicitly under `allowBuilds` in `pnpm-workspace.yaml` (currently only `esbuild`).
- One `.env` at the repo root serves the web app, the worker and the tests (Vercel uses its own
  environment variables). Secrets never go into
  version control: only `.env.example` (with no secret values) is committed.
- Architecture decisions are recorded in `docs/adr/`; agent instructions are in `CLAUDE.md`.
