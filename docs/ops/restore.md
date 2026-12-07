# Encrypted backups and recovery

Targets for owner confirmation: **RTO 4 hours; RPO 15 minutes**. The local drill measures recovery of the DEMO database, not a production SLA. OQ-15 must select the managed PostgreSQL provider/region and separate backup account or region. OQ-14 must name the backup owner, recovery operator and reviewer. P25-AC-5 remains blocked for managed PITR and operational ownership; local logical-backup recovery is independently testable.

## PITR configuration awaiting the provider

Required configuration: continuous WAL/PITR enabled; at least seven days of recovery history, preferably 30; encryption at rest and in transit; protected deletion and separate recovery permissions; recovery-point lag monitored against the 15-minute target; failed-backup/WAL alerts routed to the named owner. Record the provider resource IDs, region, configured retention, earliest/latest recovery timestamps and a successful provider restore test. No such settings are claimed to exist yet. A nightly logical dump alone cannot meet a 15-minute RPO. Provider-specific console/API steps must be added after OQ-15 is answered.

## Nightly logical backup

`scripts/backup/pg-dump.sh` streams a PostgreSQL custom archive directly through age public-key encryption. No plaintext dump is written to disk. It publishes a completed daily file only if both commands succeed, keeps the first successful backup of each UTC month, and retains the newest **30 daily and 12 monthly** copies. Repeated daily runs replace that day's daily copy; the month's first copy stays unchanged. There is no pruning after a dump/encryption failure. A directory lock prevents concurrent writes; after a crash, an operator must confirm no backup process exists before removing the stale `.lock` directory.

Prerequisites: Bash, Node 24, PostgreSQL 17 client tools (compatible with the server), and age. age is maintained upstream under BSD-3-Clause; it supplies authenticated public-key encryption rather than storing a decryption secret on the backup host. Keep the recovery identity in a separate protected secret store and test access by two authorized operators. The local verification used age 1.3.2. Backup files are untrusted until authenticated decryption succeeds.

Configuration is supplied outside tracked files:

| Variable                                      | Meaning                                                                                              |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `BACKUP_DIR`                                  | Absolute, dedicated, canonical path on durable encrypted/offsite-mounted storage; no symlink path    |
| `BACKUP_AGE_RECIPIENTS_FILE`                  | Readable file of age public recipients; contains no private identity                                 |
| `PGSERVICE`, `PGSERVICEFILE`                  | libpq service name and private service file; use a restricted backup credential and TLS verification |
| `PGPASSFILE`                                  | Optional protected password file used by that service; mode 0600                                     |
| `BACKUP_PG_CONTAINER`, `PGUSER`, `PGDATABASE` | Optional local-container client mode used by the drill instead of a host pg_dump                     |

BACKUP_DIR must initially be empty or carry this script's marker. Use mode 0700 directories and 0600 credential files, an account restricted to this backup prefix, and storage independent of the app host. Encryption does not make a same-host directory a disaster recovery copy. Do not pass a password-bearing URL on the command line. The container mode assumes local socket authentication is configured; it does not bypass PostgreSQL authorization.

After the operator configures a dedicated scheduler and environment, run `scripts/backup/pg-dump.sh` nightly (for example 20:00 UTC / 01:30 IST). Capture the generic completion record and checksum in restricted operational logs. Alert on nonzero exit, no successful backup within 26 hours, missing offsite mount, missing monthly copy, storage exhaustion, or failed decryption drill. Validate the mount before starting; do not silently fall back to an empty local mountpoint. The storage provider, mount and scheduler are owner-dependent and have not been installed by this prompt.

## Recovery procedure

1. Obtain incident approval and identify the recovery point, schema/application revision, lost-write window and destination. Pause writes before final cutover. Preserve the source and its evidence; never restore over the only production copy.
2. Provision a fresh isolated PostgreSQL instance with the required extensions and campus_owner/campus_app roles. A database dump contains database objects and grants, not cluster role definitions or provider configuration. Disable application workers, outbound email and third-party sync throughout verification.
3. For PITR, use the selected provider's approved procedure to the chosen timestamp. For a logical dump, retrieve the completed encrypted file and expected checksum from protected storage. Verify the checksum and use age with a separately retrieved recovery identity. Stream into `pg_restore --exit-on-error --single-transaction` as the owner. Use `set -o pipefail` and require success from decryption and restore. A failure means reject the fresh destination; do not promote partially restored data. Do not use `--clean` against a live database.
4. Apply the reviewed current migrations as a separate operation using `packages/db/scripts/release-migrate.ts` and the destination DATABASE_URL_MIGRATOR. Preserve the dump's migration journal. Do not seed or recreate users after restore. Compare pre/post-migration counts and documented expected migration effects.
5. Compare all table counts, representative records and business aggregates with the selected recovery point. Verify runtime-role access and absence of DDL rights, sessions, campus isolation, latest readiness snapshot, audit history and import/export state. Resolve in-flight jobs and possible duplicate emails before enabling workers. Use synthetic recipients in a staging validation environment; never send restored private records to an unapproved staging service.
6. Obtain explicit promotion approval. Change application connection strings through the secret store, roll instances, confirm readiness and business smoke tests, then re-enable workers under supervision. Retain the old instance until the recovery reviewer signs off. Record actual outage, recovery time and data loss separately from the local drill.

## Reproducible local drill

Run from the repository root with existing DEMO data and no active application workers:

```sh
node --env-file=.env scripts/backup/restore-drill.mjs
```

The script refuses a nonlocal source, a DB name without `_dev`/`_test`, URL query overrides, and a nonlocal Docker context. It uses an exported PostgreSQL snapshot for matching dump/counts, generates an ephemeral age identity, encrypts the actual dump, creates a separate PostgreSQL 17 container with a fresh `campus_msot_restore_test` DB, restores, runs the release migration entry point, compares every table count and four sample hashes, and checks campus_app can read but cannot create schema objects. It verifies the source inventory is unchanged. It removes only the container it created and the private drill files, including its temporary key. It never resets the source DB or promotes a destination.

Evidence is written to `.next/phase25-3-evidence/restore-drill.json` (or DRILL_OUTPUT_DIR). The durable report records actual timings and the data size. Repeat quarterly and after schema/tooling changes; repeat at representative production scale and with the real provider before accepting production RTO/RPO.

Sources: [PostgreSQL pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html), [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html), [libpq credential configuration](https://www.postgresql.org/docs/17/libpq-envars.html), [age encryption](https://github.com/FiloSottile/age).
