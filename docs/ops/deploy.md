# Release, staging and rollback

OQ-15 (host, managed PostgreSQL provider, region and budget) is missing. No provider adapter, infrastructure, GitHub environment, registry publication or deployment has been configured or executed. P25-AC-2 remains blocked for provider-specific release acceptance. The checked-in workflow supplies orchestration, not a claim of a working hosted deployment.

## Release contract

CI runs CHECKS, browser tests, operations-script tests and separate production web/worker image builds. CI never publishes images or deploys. `.github/workflows/release.yml` is manual (`workflow_dispatch`) and runs only from `main`. It requires a full commit SHA on main with a successful `ci.yml` run and the exact confirmation `release ENVIRONMENT SHA`.

Before enabling it, operations must configure protected `staging` and `production` GitHub environments, permitted main branch, required human reviewers and prevention of self-review where the account plan supports those controls. Keep `RELEASE_ENABLED` unset until the owner authorizes that environment. A repository administrator must verify the effective protections; a workflow reference alone does not establish approvals. Neither a typed confirmation nor this document authorizes the agent to deploy.

The publish job builds both images from the approved SHA and records their GHCR digests. A separate trusted, ephemeral Linux runner labelled `campus-release` performs preflight, migrations, rollout and verification. Do not attach an untrusted PR runner to this label. Give its registry identity read-only pull access; limit network access to the selected environment. Configure runtime secrets on the host separately; never bake them into images. Runtime SENTRY_RELEASE must equal the release SHA. Upload matching private source maps before release, following `docs/production-local.md`; live Sentry verification is still pending owner inputs.

Required environment inputs:

| Name                    | Purpose                                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `RELEASE_ENABLED`       | Explicit `true` after owner approval and provider validation                              |
| `RELEASE_ADAPTER`       | Absolute path of an operator-installed executable outside the checkout                    |
| `DATABASE_URL_MIGRATOR` | Environment secret; exposed only to the migration step                                    |
| Runtime configuration   | All production variables documented in `.env.example`, supplied to web/worker by the host |

The adapter is deliberately absent while OQ-15 is unresolved. `scripts/release/rollout.sh` refuses a missing adapter or mutable image tag. No arbitrary command string is evaluated. The owner must supply and validate this contract for the selected provider:

1. `ADAPTER preflight ENVIRONMENT`: verify the target identity/region, current and previous image digests, a recent usable backup/PITR recovery point, runtime configuration, source-map upload and schema compatibility. RELEASE_SHA, WEB_IMAGE and WORKER_IMAGE are available in the environment. Fail before migration if anything is unavailable.
2. The workflow runs `packages/db/scripts/release-migrate.ts` separately using only DATABASE_URL_MIGRATOR. It applies the reviewed SQL and pg-boss migrations, prints no URL or raw error, exits nonzero on failure, and never seeds or starts application processes. Rollout cannot follow a failed migration.
3. `ADAPTER rollout ENVIRONMENT WEB_DIGEST WORKER_DIGEST SHA`: retain at least one healthy web replica behind the load balancer; start one new replica, wait for `/api/ready`, shift traffic, then replace the other. Roll the worker with its healthcheck, graceful SIGTERM and enough drain time for active jobs. pg-boss permits overlap but external SMTP is at-least-once: check duplicate-delivery risk. Use the immutable digests and set SENTRY_RELEASE to SHA. Fail on readiness timeout; do not report a successful deployment merely because containers started.
4. `ADAPTER verify ENVIRONMENT SHA`: confirm both running digests, two healthy web replicas, worker heartbeat, external HTTPS readiness, login/TOTP, authorized campus scope, email delivery, a representative job and Sentry release. Exit nonzero on a discrepancy. Record redacted evidence and the previous digests.

The adapter cannot be honestly implemented or verified until the provider is selected. Do not substitute a no-op executable. Never use `compose.production.yml` as evidence of a rolling hosted deployment; it is a local acceptance example.

## Staging procedure

Use a separate DB, OAuth app, mail account and secrets, with DEMO data only. Provision campus_owner/campus_app with the migration/runtime privilege split; the application images do not create roles. Review the exact SQL diff and rollback compatibility. For a first empty environment, separately authorize the production-bootstrap settings operation and named HQ account creation; never run `db:seed:dev` against production.

After owner authorization, dispatch the manual workflow with the staging environment and reviewed SHA. Inspect each stage and archive its results. Rehearse the rollback below in staging before requesting production approval. Check CSP, noindex/private cache headers, `/blogs*` 410 and legacy redirects as part of the smoke test. Do not direct staging workers at production email, GitHub or Sentry resources.

## Rollback and migration exceptions

Save the previous web/worker digests and release tag before migration. Prefer a forward correction for data/schema errors. If the current schema remains compatible with the previous application, have the authorized operator use the provider adapter to roll back to those recorded digests and verify readiness and scoped behavior. Rollback is manual; the workflow does not automatically downgrade a database or replace data after a failed rollout.

Expand/contract: add compatible columns/tables first, deploy readers/writers, backfill with reviewed tooling, and remove old structures only in a later release. Never run an older migration journal as a SQL downgrade. If migration fails, stop rollout, inspect sanitized failure metadata, confirm the transaction outcome and repair forward. If data recovery is necessary, restore to a fresh instance using [restore.md](restore.md), verify it, and obtain explicit approval before connection-string promotion.

Phase 24 migration 0039 hashes session tokens irreversibly. Plaintext-session code must be stopped before that backfill and must not be rolled back afterward. A deployment crossing this boundary needs a maintenance transition and hash-aware recovery, not the ordinary rolling recipe. An empty first deployment has no legacy sessions. Do not claim zero downtime for an incompatible migration.

Sources: [GitHub manual workflows](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow), [environment protections](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments), [secret handling](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).
