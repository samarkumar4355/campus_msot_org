# REPORT — Phase 15 · Prompt 15.3

Changed files: academic import contracts/actions/tests in `packages/core/src/imports`, shared academic writer, student import header/diff/apply path, import pipeline/job context and visibility, database operations schema and migration 0024, `/hq/academics/import`, academic import forms/server bridges, shared import preview/upload UI, route/AUTHZ registration and probes, `e2e/academic-import.spec.ts`, implementation status and handoff. Implementation was already in commit `563bfb3`; this completion leaves formatting, browser-test repairs and documentation uncommitted.

Behaviour delivered: Super Admin Summary, Semester and MST/UT CSV imports use the Phase 9 upload/preview/confirm pipeline. Campus and batch are selected in the UI; batch/session/variant context is persisted. Preview shows old-to-new cell differences without domain writes. Confirmation requires fresh authentication within 15 minutes, revalidates against current state and applies all values and per-cell audits atomically with source `import`. Invalid rows prevent academic apply; stale previews and apply failures preserve domain data. Roster imports accept summary academic columns only for HQ; campus admins receive the Super Admin only rejection at header validation, including blank cells. Campus-admin job, row and report reads cannot expose academic imports.

Tests added/changed: five academic-import integration tests exercise AC-IMP-03, preview diff, every variant, blank/clear semantics, duplicates and invalid references, all-or-nothing rollback (including new roster records and marks), stale preview/authentication, per-change audits and non-HQ denials. AUTHZ has executable academic import probes. Desktop and 390px E2E cover all variants, no write during preview, confirm, persisted summary/roster values, nine academic-cell audits, accessibility, campus header rejection, denied job UI and report HTTP 404.

Checks run (actual results):

- CHECKS components passed: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (**95 files / 1,080 tests**), `pnpm build`. Format/lint/types were rerun after the browser-test correction.
- DB-CHECKS: `pnpm db:reset:local --test && pnpm db:migrate --test && pnpm db:seed:dev --test` passed (300 DEMO students), then a second guarded reset/migrate before `pnpm test`: **95 files / 1,080 tests passed**.
- `pnpm test:authz`: **14/14 passed**.
- `pnpm db:generate`: no schema changes. `pnpm -F @campus-msot/db exec drizzle-kit check`: Everything's fine.
- Final `pnpm e2e`: **120 passed, 2 established mobile gallery skips**, exit 0, **8.1 minutes**. Academic import journeys: desktop **13.3 seconds**, mobile **6.8 seconds**. Both Phase 15.2 grid journeys also passed.
- `git diff --check`: passed.

Decisions/deviations (with reason): guarded test DB validation preserves development data; reset after seed avoids known DEMO/test-fixture collisions. The earlier browser timeout was traced to `getByLabel("Campus", {exact: true})` failing to find the wrapped select, before upload. All four selectors now use combobox roles and accessible names. A 15-second action timeout exposes the failing operation, and the journey timeout was reduced from 300 to 150 seconds. The next assertion exposed documented Next streaming semantics: a not-found page after streaming begins retains HTTP 200. The test checks rendered denial plus a real HTTP 404 from the protected report endpoint. No coverage was removed. No dependency, application authorization or runner configuration change was needed. Earlier hypotheses about worker stdout, Axe and journey length did not establish the root cause and are superseded by the trace.

Migration recovery: 0024 adds `import_job.context` with an empty-object default, preserving existing student import jobs. Retain context and audit history when rolling back application code; use a reviewed forward migration for repair. Do not drop populated job data or rewrite applied migrations.

Open issues / blockers: none for Prompt 15.3. Existing development-server hydration/stream diagnostics and node-postgres/jsdom warnings were non-failing. No commit, push, deployment or non-local database operation was performed during completion.

Owner inputs still needed: none for this prompt. OQ-21 and OQ-11 retain the documented nonblocking defaults.

Next prompt readiness: **Prompt 15.4 READY**. AC-IMP-03, all-or-nothing apply, per-change audits and AUTHZ denials pass. Phase 15 remains NOT PASS until its later prompts and final audit complete.
