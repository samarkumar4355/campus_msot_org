# REPORT — Phase 16 · Prompt 16.3

Changed files: `packages/db/src/schema/readiness.ts`, migration `0026_smart_thor_girl.sql`, production bootstrap seed, `packages/core/src/scoring/{store,preview-inputs,jobs}.ts`, worker queue registration, HQ and campus-admin readiness routes, HQ editor and server actions, authorization manifest/matrix/probes, navigation, and scoring configuration tests.

Behaviour delivered: Versioned scoring configuration with a database-enforced single active version and idempotent v1 defaults. HQ can inspect version history, duplicate a draft, edit weights/rules/assessment maxima, save, preview 25 active students immediately, queue and read an all-student preview, and activate a draft with fresh authentication. The preview shows distribution and category movements. Activation retires the old version, records a `scoring.config_activate` audit with previous and new version details, and queues `readiness.recompute.all` for Prompt 16.4. Campus administrators see only the active weights and cannot call any edit or preview action. OQ-13 uses v1 defaults until HQ changes them.

Tests added/changed: AC-RDY-04 UI disabled-save test and server rejection test; integration proof of exactly one active version, activation audit and recompute job; preview inclusion of active students without a current year mapping; desktop and 390 px browser journey covering draft editing, both preview modes and campus read-only access; real authorization matrix probes for all configuration actions.

Checks run (actual results): `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (**100 files, 1,107 tests**), `pnpm build`, and `git diff --check` passed. Guarded DB-CHECKS reset/migrated/DEMO-seeded the disposable test database, then reset/migrated it again before fixture tests; `pnpm db:seed:prod-bootstrap --test` passed. `pnpm test:authz` passed **15/15**. `pnpm e2e` passed **126**, with **2 established skips**, in **8.4 minutes**. The targeted readiness journey passed on desktop and 390 px. The development database has exactly one active scoring version after E2E cleanup.

Decisions/deviations (with reason): The all-student preview includes active students without a year mapping and uses year `0` for them, so the Year 1 no-CGPA exception is not assumed. A missing or NULL verified coding metric is treated as unavailable rather than a measured zero. The disposable test database was reset after DEMO seed verification because canonical fixtures use some of the same deterministic campus identifiers. No scoring formula was changed.

Open issues / blockers: None for Prompt 16.3. The queued `readiness.recompute.all` handler is intentionally wired in Prompt 16.4.

Owner inputs still needed: None. OQ-13 remains the v1 default until HQ edits and activates another version.

Next prompt readiness: **READY — Prompt 16.4 may start.** Phase 16 remains in progress; no final phase PASS is claimed.
