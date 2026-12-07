# Backups and recovery

Backups are Supabase's own ([ADR-0009](../adr/0009-supabase-vercel-no-docker.md)). The earlier
Docker-based `pg_dump` + age scripts and the local restore drill were removed with Docker.

Targets for owner confirmation: **RTO 4 hours; RPO 15 minutes**. OQ-14 must name the backup owner,
recovery operator and reviewer.

## Configuration to confirm on the production project

- Daily backups are on (all paid plans). A 15-minute RPO needs **Point-in-Time Recovery** (paid
  add-on); daily backups alone cannot meet it.
- Backups/PITR include the app database `campus_msot_*`, not only the default `postgres` database
  (ADR-0009, open item 2). Confirm in the dashboard or with Supabase support before launch.
- Record: project ref, region, plan, PITR retention, earliest/latest recovery point and a successful
  test restore.

## Recovery procedure

1. Get incident approval. Identify the recovery point, the code revision and the lost-write window.
   Pause writes before the final switch. Never restore over the only copy of production.
2. Restore into a **new** Supabase project (Supabase's restore-to-new-project / PITR flow). Keep the
   worker stopped and outbound email and third-party sync off during verification.
3. Check the `campus_owner`/`campus_app` roles exist and have the same rights; re-run
   `packages/db/setup/roles-and-database.sql` if needed (it only resets passwords).
4. Run `packages/db/scripts/release-migrate.ts` against the restored database with its
   `DATABASE_URL_MIGRATOR`. Do not seed or recreate users after a restore.
5. Compare table counts, sample records and business aggregates with the recovery point. Verify the
   runtime role has no DDL rights, campus isolation, the latest readiness snapshot, audit history and
   import/export state. Resolve in-flight jobs and possible duplicate emails before starting the
   worker.
6. Get explicit approval, change the connection strings in Vercel and the worker host, redeploy,
   confirm readiness and smoke tests, then restart the worker. Keep the old project until the
   reviewer signs off. Record actual outage, recovery time and data loss.

Repeat a test restore quarterly and after schema or tooling changes.
