# Release, staging and rollback

Hosting is Vercel (web) and Supabase (database and storage); there are no container images
([ADR-0009](../adr/0009-supabase-vercel-no-docker.md)). Step-by-step setup:
[docs/setup/vercel.md](../setup/vercel.md). No deployment has been configured or executed, and
none happens without the owner's explicit instruction (G13).

## Release contract

1. CI (`.github/workflows/ci.yml`) passes on the commit: CHECKS and the E2E job.
2. Review the SQL diff of any new migration and its rollback compatibility.
3. Run migrations separately with `packages/db/scripts/release-migrate.ts` and only
   `DATABASE_URL_MIGRATOR` (production `campus_owner`, session pooler). It applies the reviewed SQL
   and pg-boss migrations, prints no URL or raw error, exits nonzero on failure, and never seeds or
   starts the app. Do not promote a deployment after a failed migration.
4. Promote the Vercel deployment. Set `SENTRY_RELEASE` to the commit SHA.
5. Verify: `/api/ready`, login/TOTP, campus scope, email delivery, one representative job (once the
   worker host exists) and the Sentry release. Record redacted evidence.

## Staging

Use a separate Supabase project, OAuth app, mail account and secrets, with DEMO data only (a Vercel
Preview environment pointed at it). Create the roles with `packages/db/setup/roles-and-database.sql`.
For a first empty environment, separately authorize `db:seed:prod-bootstrap` and the named HQ
account; never run `db:seed:dev` against production. Check CSP, noindex/private cache headers,
`/blogs*` behaviour and legacy redirects in the smoke test. Never point staging at production email,
GitHub or Sentry resources.

## Rollback and migration exceptions

Prefer a forward correction for data/schema errors. If the current schema is still compatible with
the previous code, use Vercel's Instant Rollback and verify readiness and scoped behaviour. The
database is never downgraded automatically.

Expand/contract: add compatible columns/tables first, deploy readers/writers, backfill with reviewed
tooling, and remove old structures only in a later release. Never run an older migration journal as
a SQL downgrade. If data recovery is needed, follow [restore.md](restore.md).

Migration 0039 hashes session tokens irreversibly. Plaintext-session code must be stopped before
that backfill and must not be rolled back afterward. An empty first deployment has no legacy
sessions. Do not claim zero downtime for an incompatible migration.
