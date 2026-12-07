# Vercel deployment (web app)

Why Vercel and no containers: [ADR-0009](../adr/0009-supabase-vercel-no-docker.md). Database and
storage setup: [supabase.md](supabase.md). Nothing has been deployed yet; deploying needs the
owner's explicit go-ahead (G13).

## Project settings

| Setting         | Value                                                                        |
| --------------- | ---------------------------------------------------------------------------- |
| Framework       | Next.js                                                                      |
| Root directory  | `apps/web` (Vercel detects the pnpm workspace and installs from the root)    |
| Install command | default (`pnpm install`); pnpm comes from `packageManager` in `package.json` |
| Build command   | default (`pnpm build` in `apps/web`)                                         |
| Node.js version | 24.x                                                                         |

`apps/web` keeps `output: "standalone"`: the local production e2e run (`pnpm e2e`, port 3200) and
`pnpm perf` start that build. Vercel ignores it for hosting.

## Environment variables

Set every `[prod-required]` variable from `.env.example` in **Project → Settings → Environment
Variables**, separately for Production and Preview. Notes:

- `DATABASE_URL`: the production project's **transaction pooler** (port 6543) as `campus_app`.
  Serverless functions open many short connections; the transaction pooler is built for that.
- `DATABASE_URL_MIGRATOR` is **not** set on Vercel. Migrations run as a separate, deliberate step
  (below), never during a build or at request time.
- `DB_RESET_ALLOWED_PROJECTS` and `ENABLE_DEV_ROUTES` must not be set; production refuses both.
- `SUPABASE_SERVICE_ROLE_KEY` is server-only. Never create a `NEXT_PUBLIC_` copy of it.
- `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`: build-time only (source maps).
- Preview deployments must point at a non-production Supabase project and mail account.

## Migrations

Run migrations before promoting a deployment whose code needs them, from a trusted machine:

```sh
DATABASE_URL_MIGRATOR="<production campus_owner, session pooler 5432>" \
  pnpm -F @campus-msot/db exec tsx scripts/release-migrate.ts
```

Use expand → migrate → contract: additive migrations first, code next, removals in a later release.
Migration 0039 (session-token hashing) has no downgrade.

## Worker

The worker (`apps/worker`: emails, Codeforces/GitHub sync, readiness, PDF exports) is a long-running
process and cannot run on Vercel. Until its host is chosen (ADR-0009, open item 4), queued jobs
wait in the database. To run it on any Node host:

```sh
pnpm install --frozen-lockfile
pnpm -F worker build
pnpm -F worker start   # needs the worker's env vars; DATABASE_URL on the SESSION pooler (5432)
```

## Rollback

Use Vercel's **Instant Rollback** to the previous deployment if the database schema is still
compatible with it. Otherwise fix forward. Data recovery uses Supabase backups/PITR; restore to a
new project, verify, then switch connection strings.
