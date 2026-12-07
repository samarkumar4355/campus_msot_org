# REPORT — Phase 14 · Prompt 14.2

Changed files: migration 0021 and Drizzle schema/metadata; `@campus-msot/core/manual-stats`; verification registry adapter; profile loader, action and card; worker queue registration; AUTHZ matrix/probes; schema, verification and manual-stat integration tests; implementation status and handoff.

Behaviour delivered: linked students can submit manual LeetCode, CodeChef and GFG metrics on `/app/me/profile`; pending values are labelled “Self-reported · pending” and never written to current metrics. The campus-scoped `platform_stats` queue shows values beside the canonical public-profile link. Verification upserts manual current metrics and sync state; rejection requires a reason and notifies the student. Unsupported streak, calendar and global rank remain NULL with `not_available`. Daily maintenance applies the configured 45-day stale threshold and emits idempotent monthly-age reminders.

Tests added/changed: three PostgreSQL integration scenarios cover submit → queue → verify → current metrics, another-campus 404, rejection/notification, a later pending payload leaving verified metrics unchanged, stale transition from the setting, exact reminder text and reminder deduplication. AUTHZ adds both actions across all nine canonical actors. Schema inventory and queue registry expectations include the new table/kind.

Checks run (actual results): `docker compose up -d && docker compose ps` (Postgres and Mailpit healthy); targeted manual-stat integration **3/3**; CHECKS exit 0 with formatting, lint, strict types, **89 files / 1,061 tests**, worker build and Next production build (53 routes); DB-CHECKS exit 0 after guarded local dev reset, migrations through 0021, DEMO seed (300 students), then **89 files / 1,061 tests**; AUTHZ exit 0, **14/14**. The first broad CHECKS run correctly failed two stale Phase 13 expectations (table inventory and registry count); both were updated and the complete command was rerun green. E2E was not requested by Prompt 14.2.

Decisions/deviations (with reason): OQ-06 remains manual only. CodeChef stars are student-reported. No `codechef.starBands` setting was created because this prompt did not verify CodeChef's published rating divisions, as required by G4. The maintenance job runs daily so the 45-day transition is timely; reminder event keys use 30-day age buckets so reminders remain monthly and idempotent. No dependency was added. Migration 0021 is additive; retain it on application rollback and use a reviewed forward repair. Only an empty disposable database may drop `manual_stat_submission` and then `manual_stat_submission_status`.

Open issues / blockers: none for Prompt 14.2. Automated LeetCode/CodeChef remains explicitly out of scope. Phase 14 is not yet PASS.

Owner inputs still needed: none for manual mode. Written approval and a separate conditional plan would be required before any automated LeetCode work.

Next prompt readiness: READY for Prompt 14.3. Pending submissions are proven absent from `coding_metrics_current`, and verification works end to end.
