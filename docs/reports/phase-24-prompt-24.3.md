# REPORT — Phase 24 · Prompt 24.3

Date: 2026-12-04 (Asia/Kolkata). **Prompt 24.3 COMPLETE; Prompt 24.4 READY when invoked. Phase 24 remains IN PROGRESS.**

## Precheck (G1)

The 151 inherited paths, hashes, branch (`phase-15-progress`), HEAD (`3bf9151`) and unstaged index exactly matched the 24.2 handoff. Fresh AUTHZ passed 27/27 in 33.32 s; focused auth/wrapper/log/AST/DB-log checks 39/39; public crawler/stored XSS passed 6/6 across desktop, 390 px and production in 45.3 s. Four captured logs passed the privacy scan and pnpm audit had zero findings. Logs: `/tmp/p24-3-precheck-*.log`; baseline: `/tmp/p24-3-baseline.json`. XERJ was attempted with feedback disabled; localhost:9200 was unavailable, so targeted local reads were used. No repository data was submitted externally.

## Behaviour delivered

- `maintenance.purge` runs daily at 03:15 Asia/Kolkata through the existing exclusive/retryable pg-boss worker. Its strict payload carries no user-selected scope or retention override. The typed DB setting `retention.deactivatedContactYears` defaults to 2 and validates integers 1–100; missing settings use the default and invalid stored values abort before deletion. OQ-24 remains pending.
- Expired activation/set-password/staff-invite tokens, Better Auth reset/verification values and sessions are deleted at expiry. Import row parsed payloads/diffs/errors older than 30 days are deleted; the parent job metadata remains. The strict row-age cutoff retains exactly-30-day rows until the next run.
- Expired export bytes/snapshots are cleared, and an independent 24-hour age condition prevents a later expiry from extending retention. The existing five-minute export job remains, in addition to the daily sweep. Request/download expiry behavior stays intact.
- Inactive students with a deactivation date beyond the calendar-year cutoff have phone, profile bio/contact URLs/extra links/resume opt-in cleared. External-account handles and URLs become non-deliverable tombstones and are deactivated; their IDs and metric relationships remain. Required unique email columns use deterministic UUID-based `students.invalid` / `accounts.invalid` tombstones, never an invented usable address. A linked login without a current grant is disabled, its mirrored contact identity cleared, and sessions revoked. An active account with an independent current staff/HQ grant retains its operational login identity; disabled accounts are cleared even if an old grant remains. Daily eligibility also revisits a previously retained account identity after its grant is revoked. Roster IDs/name/roll, academic/metric/snapshot history and audit records remain; this is contact retention, not complete erasure. Reactivation does not reconstruct removed contacts; the existing roster update flow can assign a new approved email.
- Contacts are selected in batches of 200 under row locks, with SKIP LOCKED so concurrent lifecycle edits are not overwritten; skipped rows remain eligible for a later run. All purge classes and the aggregate system audit share one transaction. Audit failure rolls everything back. Repeated execution is idempotent; removed contacts are not copied into logs or the new audit. Previously retained audit diffs remain subject to their separate five-year policy.
- AC-OPS-02 executes every registered audited action/handler through real policies, handlers and PostgreSQL. **99/99** pass: 95 actions and four handlers. It checks one matching primary audit per request/action, actor/roles, action/entity, nonempty entity ID, timestamp, campus where required and export metadata. Intentional nested events (e.g. individual academic field changes or password-change session revocation) remain separate. Password changes use a real Better Auth fixture, not a simulated API response.
- The completeness test exposed missing identifiers on academic/assessment grid summary audits. Both now identify the batch and retain the grid context; existing per-field audits remain.
- Runtime audit UPDATE/DELETE/TRUNCATE denials are reverified, with the original row unchanged afterward. Catalog checks assert campus_app is neither superuser nor BYPASSRLS and has INSERT/SELECT but no mutation permissions on audit_log.

## Tests and focused evidence

Purge integration tests cover all three activation-token purposes, verification/reset values, session expiry, all three import kinds, export snapshots/bytes, contact boundaries and configured periods, active/recent/undated exclusions, live staff identity, idempotence, preserved academics/metrics/audit history, invalid configuration, audit-failure rollback and calendar/schedule rules. The focused purge/audit/schema run passed 61/61; purge checks passed 16/16 after the final counter/history and grant-lifecycle assertions.

The real worker E2E passed 2/2 in 39.9 s. It inspects the persisted cron/timezone, queues the job, waits for its actual completed state and reads the resulting deleted/cleared rows and append-only audit. The test creates only DEMO fixtures and cleans its own job/domain rows without deleting audit history.

Failure history: the new audit gate initially failed on missing grid identifiers and on absent success probes for revoke-all, password change and the import-report route. Those now execute real implementations. An initial fixture-constant import and unsafe Vitest matcher typings were repaired. These failed iterations are not full passing gates. Focused evidence: `/tmp/p24-3-focused-fourth.log`, `/tmp/p24-3-purge-final-focused.log`, `/tmp/p24-3-retention-e2e.log`, `/tmp/p24-audit-completeness.json`.

## Decisions/deviations and owner inputs

[ADR-0007](../adr/0007-postgresql-row-level-security.md) defers RLS and records the residual DAL risk, direct/indirect table coverage, auth/global/public/HQ/job authority, pool connection pinning, SET LOCAL/savepoints and the test/migration criteria for adoption. [ADR-0008](../adr/0008-audit-hash-chain.md) defers the optional chain until independent anchoring, operations ownership, serialization/order/late rows and retention/restore verification are specified. Both dispositions are recorded in prompts.md §15.3. No partial RLS or cryptographic tamper-evidence claim is introduced.

The existing audit secret-key redactor conservatively redacts the numeric activationTokens/verificationTokens fields because their names contain token. Their exact numeric totals remain in the pg-boss job result; the other aggregate audit fields remain available. No removed contact value is recorded.

No new dependency, public schema migration, UI feature, scoring/role/visibility change or non-local operation. The new queue is created with owner-only `pnpm db:migrate`, as with existing queues; production deployment would need that normal migration step before starting the new worker. OQ-23 stays off. OQ-24 legal/contact-retention approval remains open. The 24.2 plaintext-session-storage and historical credential matrix approximation items remain for the final audit. Performance/accessibility work remains 24.4.

## Checks run (actual results)

The first gate attempts stopped on formatting after ESLint and a worker import-order error; both were repaired. A subsequent full test run was interrupted deliberately to fix the disabled/grant-revocation identity-retention edge and add its regression. It is not a passing gate. The new grant-lifecycle fixture initially violated the existing revocation timestamp constraint; its grant date was corrected and all 16 purge checks passed. Fresh guarded DB-CHECKS through 0038 and queue migration with DEMO seed/bootstrap pass. CHECKS passed format/lint/strict typecheck, **135 files / 1,358 tests in 215.13 s**, and both builds. AUTHZ passed **28/28 in 35.61 s**, including 99/99 AC-OPS-02 operations. Logs: `/tmp/p24-3-validation-{db,checks,authz}.log`.

The optional worker stopped cleanly; the coordinator's later attempt to stop its already-stopped PID returned an error after successful CHECKS/AUTHZ. Full E2E continued separately through `/tmp/p24-3-run-browser.sh` with its own real worker; this cleanup error is not represented as a successful coordinator run. That browser/log/audit runner exited 0.

| Gate                | Actual final result                                                                                                                             | Evidence                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| DB-CHECKS           | Guarded disposable dev/test resets; migrations through 0038 plus new queue; 300 DEMO students and bootstrap; full tests below pass              | `/tmp/p24-3-validation-db.log`      |
| CHECKS              | Format/lint/strict typecheck; 135 files / 1,358 tests, 215.13 s; web and worker builds                                                          | `/tmp/p24-3-validation-checks.log`  |
| AUTHZ               | 28/28 across three files, 35.61 s; 99/99 AC-OPS-02 registrations                                                                                | `/tmp/p24-3-validation-authz.log`   |
| E2E                 | 164 passed / two intentional mobile gallery skips, 12.3 min; no failures/flaky retries                                                          | `/tmp/p24-3-validation-e2e.log`     |
| Captured logs       | All four CHECKS/AUTHZ/optional-worker/E2E logs pass the privacy scan                                                                            | `/tmp/p24-3-validation-logscan.log` |
| Dependencies        | Zero findings at every severity, no exceptions                                                                                                  | `/tmp/p24-3-validation-audit.json`  |
| Final hygiene/scope | Formatting/whitespace/source/secret checks pass; 151 frozen source/configuration hashes match; 22 owned / 164 total paths; HEAD/index unchanged | `/tmp/p24-3-final-state.json`       |

Both final retention worker journeys passed against the current eligibility code. Desktop/mobile/production crawler and stored-XSS checks also pass. Runtime audit permission tests run as campus_app and preserve the rows after rejected UPDATE/DELETE/TRUNCATE. [Durable AC-OPS-02 evidence](phase-24-audit-completeness.json) records all 95 actions/four handlers, their expected audit identity and checked field names. The worker/browser servers stopped cleanly. GitHub-hosted CI was not run because nothing was pushed.

## Recovery and readiness

On application rollback, unschedule the new maintenance.purge job as part of the reviewed deployment procedure and stop its worker handler; keep audit/domain history, queue metadata and the existing export purge. No public schema rollback is needed. Contact values deliberately removed by a committed purge cannot be reconstructed by application rollback; restoration would require an approved backup/retention procedure. Only guarded disposable local resets were used here. No commit, push, deployment or production operation is authorized.

Next prompt readiness: **READY for 24.4 when invoked: all required gates pass, AC-OPS-02 is 99/99 and ADR-0007 exists.** Phase 24 remains IN PROGRESS.

## Changed files

22 prompt-owned paths relative to the 151-path 24.2 baseline. No inherited path was removed.

- `IMPLEMENTATION_STATUS.md`
- `PHASE_HANDOFF.md`
- `apps/web/test/authz/audit-completeness.int.test.ts`
- `apps/worker/src/index.ts`
- `docs/adr/0007-postgresql-row-level-security.md`
- `docs/adr/0008-audit-hash-chain.md`
- `docs/reports/phase-24-audit-completeness.json`
- `docs/reports/phase-24-prompt-24.3.md`
- `e2e/retention.spec.ts`
- `package.json`
- `packages/core/package.json`
- `packages/core/src/academics/index.ts`
- `packages/core/src/assessments/index.ts`
- `packages/core/src/authz/matrix-fixtures.ts`
- `packages/core/src/authz/testing.ts`
- `packages/core/src/exports/worker.ts`
- `packages/core/src/maintenance/purge.int.test.ts`
- `packages/core/src/maintenance/purge.ts`
- `packages/core/src/settings/registry.ts`
- `packages/db/src/job-config.ts`
- `packages/db/test/schema.int.test.ts`
- `prompts.md`
