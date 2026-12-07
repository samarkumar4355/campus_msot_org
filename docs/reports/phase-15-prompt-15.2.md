# REPORT — Phase 15 · Prompt 15.2

Changed files: new `packages/db/src/schema/academics.ts`, migration 0023 and its snapshot/journal; schema barrel and schema scope test; new `packages/core/src/academics/{input,index,academics.test,academics.int.test}.ts` and package exports; `/hq/academics`, shared academic grid, server-action bridge; HQ navigation and route manifest; AUTHZ matrix/probes; `e2e/academics.spec.ts`; status and handoff documentation. The existing uncommitted Phase 14 changes are preserved.

Behaviour delivered: HQ-only academic summary, semester SGPA and MST/UT grid. Campus, batch, session and view selection; sticky roll/name column; arrow, Enter and Tab navigation; spreadsheet paste with overflow rejection; changed-cell indicators; client/server range and precision validation; old-to-new review; a single transaction under `requireFreshAuth(15)`; per-cell `academic.*` audits and a history drawer. Summary blanks clear nullable values. Required semester/internal cells cannot be blank. Zero is preserved.

The transaction locks affected students in stable order, rechecks current campus/batch membership, rejects stale before-values and writes all rows and audits together. A semester already recorded under another session produces a recoverable selection error. Academic mutations and history are HQ-only. Existing student activity queries select `entity_type=student` and cannot expose the new `academic_cell` audit records.

Schema: academic percentages 0–100, CGPA/SGPA 0–10, nonnegative smallint backlogs, semester 1–12, MST/UT kind, positive sequence/max score and score within maximum. Semester uniqueness is `(student_id, semester_no)`. Internal uniqueness uses `NULLS NOT DISTINCT` for `(student_id, session_id, semester_no, kind, sequence, subject)`, including subject-less entries. Foreign keys and updated-at triggers are included. No assessment-score tables or assessment types are added before Prompt 15.4.

Tests added/changed: six unit/integration tests cover numeric/date validation, all three views, per-cell audits, zero values, stale conflicts, rollback after an earlier row was written, invalid-cell all-or-nothing behavior, stale authentication, HQ-only save/history denials and direct database constraints. AUTHZ includes executable save/history probes for all nine actors and the HQ route. Browser journeys on desktop and 390 px exercise keyboard save, invalid-cell blocking, paste, reload persistence, audit history, semester/internal entry, axe and overflow.

Checks run (actual results): focused academic tests **6/6**; focused academic E2E **2/2**. Guarded DB validation reset/migrated/seeded the disposable test database through 0023 with 300 DEMO students, then reset/migrated again before the fixture-based suite: **94 files / 1,075 tests passed**. CHECKS passed formatting, lint, strict types, **1,075/1,075 tests**, web and worker production builds. AUTHZ passed **14/14**. `pnpm db:generate` reports no schema changes and `drizzle-kit check` passes. Full E2E: **118 passed / 2 established mobile gallery skips** in 7.6 minutes. Both academic journeys passed in the full suite.

Decisions/deviations (with reason): disposable `--test` DB validation preserves the development database. The additional reset before `pnpm test` avoids the DEMO-versus-test fixture collision verified in Prompt 15.1. Migration 0023 was also applied to the local development database for E2E. No new dependency. OQ-21 remains campus-admin assessment entry enabled by default; OQ-11 remains read-only self academics; neither blocks. Academic imports, assessment entry, title-tiered reads and readiness computation remain later prompts.

Readiness hook: `AcademicChangeEvent` and `AcademicSaveResult.change` return the changed student IDs and source `grid` after a successful transaction. No recompute job, placeholder computation or fake score is invoked.

Migration recovery: migration 0023 is additive. On application rollback, retain the academic tables, audit history and constraints; use a reviewed forward repair. Only on an empty disposable database may the three new tables be removed, after which the guarded reset/migrate workflow reconstructs schema and migration bookkeeping. Never drop populated academic tables or rewrite an applied migration.

Open issues / blockers: none for Prompt 15.2. Existing jsdom canvas, node-postgres deprecation and Next development diagnostics remain non-failing.

Owner inputs still needed: none for Prompt 15.2.

Next prompt readiness: **Prompt 15.3 READY**. The transactional save, per-cell audit and AUTHZ-denial gate passes. Prompt 15.3 has not started. Phase 15 is not PASS until Prompt 15.6 completes. No commit, push, deployment or non-local database operation.
