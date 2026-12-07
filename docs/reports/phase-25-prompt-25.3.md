# REPORT — Phase 25 · Prompt 25.3

**2026-12-05 — Local restore drill executed; provider-dependent release/PITR acceptance remains BLOCKED.** No deployment, workflow dispatch, registry publication or non-local database operation was performed.

**Changed files:** `.github/workflows/ci.yml`, new manual `release.yml` and `.github/actionlint.yaml`; `packages/db/scripts/release-migrate.ts`; `scripts/release/rollout.sh` and its tests; `scripts/backup/pg-dump.sh`, `store.mjs`, `restore-drill.mjs` and backup tests; seven runbooks under `docs/ops`; `.gitignore`, `.dockerignore`, the Node-script globals in `eslint.config.js`; this report, drill evidence, status and handoff. Inherited Phase 22–25.2 changes remain uncommitted and preserved.

**Behaviour delivered:** CI builds both production images and tests the operations scripts. Manual release orchestration requires an enabled protected environment, an explicit full main-branch revision and successful CI, publishes immutable image digests, runs a migration-only entry point separately, then invokes rollout and verification. Missing provider adapters fail closed. The adapter and hosted infrastructure are not implemented while OQ-15 is missing; the workflow has not been run remotely.

The nightly-backup script streams a custom PostgreSQL dump through authenticated age encryption into configurable dedicated storage. It keeps 30 daily and 12 monthly copies, preserves the first monthly copy, refuses concurrent runs/unrelated directories, and never replaces the last successful copy or prunes on dump/encryption failure. No plaintext archive is written. Offsite storage and scheduling are documented but not configured. Runbooks cover staging/rollback, recovery, incidents, API outages, credential rotation, import mistakes and term rollover.

**Tests added/changed:** Six Node tests exercise real age encrypt/decrypt and tamper detection, retention, failed dump/encryption preservation, storage ownership and locking, rejection of nonlocal/nondisposable/redirected restore inputs, missing/invalid migration credentials without disclosure, immutable release digests, and rollout/verification ordering. The release adapter in unit tests is explicitly a local fixture, not a real provider. The separate drill uses actual PostgreSQL data, pg_dump, pg_restore and migrations.

**Checks run (actual results):**

| Command / check                                                                        | Result                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1: 25.2 source/asset hygiene and local container acceptance harnesses                 | Passed: 951 frozen files unchanged before edits; both UID-1000 images healthy; 26 missing-setting probes, unavailable-DB behavior, redirects and local telemetry passed.                                |
| Targeted 25.2 prerequisite tests                                                       | 6 files / 59 tests passed.                                                                                                                                                                              |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`          | All passed; unit/integration suite passed 140 files / 1,412 tests in 248.65 s. Web and worker builds passed.                                                                                            |
| `shellcheck scripts/backup/*.sh scripts/release/*.sh`; `actionlint`                    | Both passed.                                                                                                                                                                                            |
| `node --test scripts/backup/*.test.mjs scripts/release/*.test.mjs`                     | 6 passed, zero failed (3.03 s).                                                                                                                                                                         |
| `node --env-file=.env scripts/backup/restore-drill.mjs`                                | Passed: 80 tables, 300 students, four sample hashes; 3.343 s total.                                                                                                                                     |
| `docker build -f apps/web/Dockerfile -t campus-msot-web:p25-3 .` and worker equivalent | Both passed locally. Nothing was published.                                                                                                                                                             |
| E2E / AUTHZ / DB-CHECKS                                                                | Not repeated for 25.3: no UI, authorization surface, schema or seed changed. G1 reverified 25.2 runtime deliverables; its historical full E2E plus four targeted retries remains documented separately. |

Source preservation and cleanup: 947 of 951 prerequisite source files are unchanged; only the four intended existing configuration files changed. All 24 new/changed files were scanned against seven configured secrets. The captured CHECKS log passed the privacy scanner. HEAD/index are unchanged; no drill key or owned restore container remains. Final formatting and lint were repeated after the workflow/test and documentation refinements. Existing development-password placeholders in the unchanged `.env.example` were not counted as newly introduced secrets.

## Executed restore drill: AC-OPS-01

Durable evidence: [phase-25-restore-drill.json](phase-25-restore-drill.json). Completed **2026-12-05 03:10:35 IST** (2026-12-04 21:40:35 UTC). This is a small local DEMO database, not production-scale recovery evidence.

| Measured stage                                 |  Actual time |
| ---------------------------------------------- | -----------: |
| Snapshot dump and encryption                   |       243 ms |
| Fresh disposable PostgreSQL provisioning       |     1,119 ms |
| Authenticated decryption and restore           |       279 ms |
| Release migrations                             |     1,216 ms |
| Final verification                             |        80 ms |
| Total, including setup and intermediate checks | **3,343 ms** |

An exported read-only PostgreSQL snapshot supplied the source inventory and dump. The **348,245-byte encrypted archive** restored into a newly created, isolated PostgreSQL 17 container/database. All 80 public/drizzle/pgboss table counts matched before and after running the release migration entry point. Counts include 300 students, 300 enrolments, 300 profiles, three campuses and 40 recorded application migrations. Samples of campus, student, academic session and scoring configuration matched by SHA-256; no student rows or secrets appear in the evidence.

Migrations ran with NODE_ENV=production and only DATABASE_URL_MIGRATOR plus operating-system PATH/HOME; application runtime credentials were absent. The restored journal was already current, so this verifies successful idempotent migration execution, not an untested upgrade path. campus_app could read students and lacked public-schema CREATE permission. The source inventory remained unchanged. The owned temporary container, encryption identity and private backups were removed after verification; the source was neither reset nor restored over.

**RTO 4 h / RPO 15 min remain owner-confirmation targets.** This drill passes the local restore-and-timing requirement. It does not prove managed PITR, offsite availability, production scale or a 15-minute recovery point. A nightly logical dump alone cannot satisfy that RPO.

**Decisions/deviations (with reason):** OQ-15 is unanswered, so the implementation provides tested orchestration and an explicit adapter contract, with no invented provider commands or successful hosted rollout. Release remains disabled until protected environments, a trusted runner, provider adapter and recovery preflight are configured and verified. The source DB was read only; a fresh owned container avoided destructive reset operations. No migration or seed was added. Backup archives and private age identities are excluded from both Git and Docker context.

No application dependencies were added. Local verification used maintained age 1.3.2 (BSD-3-Clause), ShellCheck 0.11.0 (GPL-3.0) and actionlint 1.7.12 (MIT); these are operational/developer tools, not shipped runtime dependencies. age provides authenticated encryption and key separation. Existing PostgreSQL, Node and pnpm tooling handles dump, restore and migrations. Official documentation sources are linked in the deployment and restore runbooks.

Initial harness runs caught an existing-directory error in backup finalization and a macOS canonical-temporary-path mismatch in the tests; both were repaired before the successful runs. CI review also caught and repaired the missing dependency-install step for operation tests. No failed check was skipped. Existing pg client deprecation warnings remain unchanged.

**Open issues / blockers:** P25-AC-2 is BLOCKED for provider adapter and hosted release validation. P25-AC-5 is BLOCKED for provider-specific PITR, independent storage/scheduling and operational ownership; its local restore drill is complete. P25-AC-4 remains BLOCKED and legal banners stay. P25-AC-6 runbooks are written, but owner acceptance and the later final matrix/checklist are outstanding. Codeforces/GitHub have no generic manual-stats switch, and BETTER_AUTH_SECRET rotation has no automatic MFA rekey tool; the runbooks describe these limits rather than unsupported procedures. Live Sentry and production email/domain acceptance remain blocked as recorded in 25.2. Phase 25 is not PASS.

**Owner inputs still needed:** OQ-15, OQ-14, OQ-22, OQ-01, OQ-24, SENTRY_DSN and OQ-16 are still missing. For this prompt: **provide the hosting and managed PostgreSQL providers, region and budget (OQ-15); name the operations, on-call, backup/restore and snapshot-schedule owners, and confirm or revise RTO 4 h / RPO 15 min (OQ-14).** Provider selection also needs an independent backup storage account/region and recovery permissions. The remaining exact requests and criterion mapping are retained in the [25.2 report](phase-25-prompt-25.2.md); no secret values belong in tracked files.

**Next prompt readiness:** READY for the parts of 25.4 whose inputs are available. The actual restore drill is complete and documented; provider-dependent parts of 25.3 and their acceptance criteria remain BLOCKED, not complete. Prompt 25.4 has not been implemented. No deployment will happen without the owner's explicit instruction in this chat. No commit or push occurred.
