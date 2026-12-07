# REPORT — Phase 23 · Prompt 23.4

Date: 2026-12-04 (Asia/Kolkata). Branch `phase-15-progress`, HEAD `3bf9151`. Final audit and repair; no commits, push, deployment or non-local database operation.

Status: **PASS — P23-AC-1…4 and audit A1–A13 are met. Phase 24 Prompt 24.1 is READY in a fresh chat, subject to its independent prerequisite gate.**

## Precheck and full intended diff

Re-read prompts.md §0, Phase 23/P23-AC-1…4 and plan.md §14.2. Live state matched all 114 inherited paths and 109 source/config/migration hashes from Prompt 23.3. Nothing staged. Fresh precheck passed **49/49** coverage/privacy/PDF tests in **7.76 seconds**. Snapshot comparison confirms migration 0038 adds only `public.export_job`, with no retained table changes. Dependencies and inherited Phase 22 work remain as documented; no new dependency/migration is added by this audit.

Reviewed the pipeline/schema/worker, scoped list and field projections, API contracts, menu/route coverage, own-data assembly/quota, test and UI diffs, dependency/import changes, and additive migration/recovery. Scope is Phase 23 exports plus the preserved Phase 22 baseline. No later/deferred implementation is authorized.

## Findings, repairs and regression evidence

The new regressions failed before repair: **three tests failed / four passed**, with seven assertions identifying readable-context failures, foreign label disclosure and authorization ordering (`/tmp/p23-4-context-red.log`).

- Student roster filters use `batch`, while the PDF header resolved only `batchId`; assessment type filters also showed UUIDs. Context now resolves the supported batch/session/section/assessment/student/snapshot/import/actor labels. Caller-provided IDs remain an honest fallback when a permitted label is unavailable.
- An empty scoped export could still reveal foreign batch and section labels through unscoped header lookups. Tenant-owned label lookups now use the branded Scope's campus predicate; section lookup joins its owning batch. Actor labels require an audit event within scope. Student labels additionally reuse the existing field-visibility SQL predicate, so HQ/student narrowing cannot be bypassed by header metadata. Regression fixtures prove foreign batch/section/student names stay out of the projected document.
- A requester whose grant was revoked and whose auth was stale received a re-auth response before current authorization was checked. Current capability/audience/campus/column checks now precede freshness, preserving 404 for revoked access and 403 for an authorized stale requester.

The additional private-name regression reproduced the issue (**one failed / six passed**) before adding the existing visibility predicate; evidence is `/tmp/p23-4-private-context-red.log`. The initial full validation sequence was interrupted for this repair and its worker shut down cleanly; no partial run is counted as a full pass. Focused repair checks pass **51/51 in 7.54 seconds**. A test expectation was aligned with the existing title-case context label; PDF.js transform data is validated from unknown before measuring actual text size. Lint and strict typecheck pass.

The browser trace now downloads the same **237 filtered rows as CSV and PDF**, despite UI pagination; checks explicit foreign-campus CSV/PDF denial, requester-only access and expiry; and retains browser-side PDF evidence for visual inspection. HQ academic re-auth and student own-data JSON/CSV/quota/list denial remain covered. All six desktop/mobile journeys pass in **1.1 minutes** (`/tmp/p23-4-focused-e2e.log`). These are client/test downloads; application code does not write export files to disk.

## Required gates and acceptance trace

Fresh guarded DB-CHECKS passed dev/test resets and migration through 0038, DEMO seed and settings/scoring bootstrap. CHECKS passed format/lint/strict typecheck, **130 files / 1,324 tests in 212.93 seconds**, and web/worker builds. AUTHZ passed **21/21 in 26.88 seconds**. A dedicated development worker ran during both gates and shut down cleanly; Playwright manages the real worker for full E2E, which passed **156 tests / two established mobile gallery skips in 12.3 minutes**, with no failures or flaky retries. Source is frozen at 109 config/source/migration hashes.

| Audit | Evidence / current result                                                                                                                                                                                                                     |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1    | Re-read the Phase 23 criteria and plan.md §14.2; trace below maps each criterion.                                                                                                                                                             |
| A2    | Reviewed intended API/UI/registry/DAL/worker/schema/test changes; identified inherited Phase 22-only paths and verified frozen baselines. Migration metadata changes only export_job.                                                         |
| A3    | Fresh 49-test prerequisite run; repaired regressions and focused 51-test run; six browser journeys.                                                                                                                                           |
| A4    | DB-CHECKS, CHECKS, AUTHZ and full E2E pass with the worker running as described.                                                                                                                                                              |
| A5    | Real campus-admin CSV/PDF of the same 237 filtered rows; HQ academic re-auth and PDF; own-data JSON/CSV. Both viewports pass focused checks.                                                                                                  |
| A6    | Foreign-campus CSV/PDF 403; other requester/status and expired download 404; ordinary student list denial. Revoked+stale requester also 404.                                                                                                  |
| A7    | Parsed repeated headers/footer/context, actual 9 pt text and A4 portrait/landscape. First/last student and academic pages inspected; retained eight-column layout fixture re-rendered with the unchanged renderer. No text-boundary overflow. |
| A8    | Seven original failed assertions plus private-name regression reproduced and repaired. All final gates pass after the last repair; interrupted checks are not treated as passes.                                                              |
| A9    | Changes cover Phase 23 exports and preserved inherited Phase 22 work only; no Phase 24/deferred feature.                                                                                                                                      |
| A10   | No application PDF file-writing calls. Bytea + temporary projected JSON are purged. All 115 intended paths scanned for configured secrets; 102 intended TS/TSX files pass AST any/debug/unfinished-marker checks.                             |
| A11   | IMPLEMENTATION_STATUS.md records Phase 23 PASS with actual evidence.                                                                                                                                                                          |
| A12   | PHASE_HANDOFF.md records final contracts, recovery and fresh Phase 24 kickoff prerequisites.                                                                                                                                                  |
| A13   | No staging, commit, push, deployment or non-local database action; 109 source hashes and all 115 intended paths verified; eight audit-owned paths only.                                                                                       |

PDF evidence: actual browser student export has eight A4 portrait pages; academic summary has three A4 portrait pages. The retained eight-column fixture has three landscape pages; renderer source is unchanged from its verified baseline. All measured text is exactly 9 pt; all 14 inspected-document pages have zero text extents outside page bounds. First/last pages show legible text, full context, repeated table headers and page/confidentiality footers, without clipping or overlap. Browser copies/PNGs are test evidence under `/tmp`; no PDF is authored or stored by application filesystem code. Evidence: `/tmp/p23-4-visual.json`, `/tmp/p23-4-visual.log`, `/tmp/p23-4-*-page-*.png`.

Commands actually run: `docker compose up -d`; `pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev && pnpm db:seed:prod-bootstrap`; `pnpm db:reset:local --test && pnpm db:migrate --test`; `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`; `pnpm test:authz`; `pnpm e2e`. Dedicated worker: `pnpm -F worker build`, then `node --env-file-if-exists=.env apps/worker/dist/index.js`. A temporary caffeinate assertion avoids idle sleep without changing system settings. Gate logs: `/tmp/p23-4-final-{services,db,test-db,checks,authz,e2e}.log`; worker lifecycle: `/tmp/p23-4-worker.log`. Scope/source evidence: `/tmp/p23-4-{baseline,source-hashes,paths,scan}.json`.

## Decisions, recovery and remaining work

No new dependency, schema, seed, scoring formula, privacy default, unrelated feature or deferred integration change. Retain additive migration 0038, audit/domain records and expiry purge on application rollback. Only guarded disposable local dev/test resets are permitted. Existing esbuild/cross-spawn advisories remain documented for Phase 24 hardening; no exemption or unrelated upgrade.

Open Phase 23 blockers / owner inputs: none. Phase 23 is **PASS**. Phase 24 Prompt 24.1 is **READY in a fresh chat**, where its prerequisite checks must be independently rerun. No Phase 24 implementation started.

## Acceptance criteria and final evidence

| Criterion | Result | Evidence                                                                                                                                                                                                                                                                                             |
| --------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P23-AC-1  | PASS   | Migration 0038/bytea, real worker PDF rendering; parsed A4 portrait/landscape, 9 pt text, repeated headers/context/footer and selected columns; 237 full filtered rows, queued 2,001-row notification/idempotence; requester/current-grant protection; exact 24-hour denial and byte/snapshot purge. |
| P23-AC-2  | PASS   | 40 coverage tests classify every one of 64 admin/HQ routes: 38 lists / 26 reasoned non-lists. All 46 registered definitions have rendered CSV/PDF menus and both executable formats.                                                                                                                 |
| P23-AC-3  | PASS   | Selected sensitive-column fresh auth before export; private/current-scope metadata; persisted audits; own JSON/CSV, private-note/foreign-subject exclusion, three combined downloads per IST day, and student list denial.                                                                           |
| P23-AC-4  | PASS   | Fresh DB-CHECKS; CHECKS 130 files / 1,324 tests (212.93 seconds) and builds; AUTHZ 21/21 (26.88 seconds); E2E 156 passed / two established skips (12.3 minutes), with worker lifecycle evidence.                                                                                                     |

Post-run read-only SQL confirms two 237-row CSV audits and two 237-row PDF audits; four sensitive PDF requests in total; four own JSON and two own CSV successes; two own-data quota refusals. CSV audits include both sensitivity values. The probe returns only aggregate audit metadata, never exported field values (`/tmp/p23-4-audit-probe.log`).

All **109 frozen source/config/migration hashes** match. All **115 intended paths** are accounted for: **88 Phase 23 paths plus 27 inherited-only Phase 22 paths**, with no unrelated new feature. This audit owns **eight paths**. All 102 intended TS/TSX files pass AST any/debug/unfinished-marker scans. Configured-secret, application file-writing, whitespace and final formatting checks pass. No staged changes; HEAD remains `3bf9151`; no commits, push, deployment or non-local database operation. Final evidence: `/tmp/p23-4-final-state.json`.

## Changed files in this audit

- `packages/core/src/exports/pdf.ts`: scoped/readable/private filter context and current authorization before fresh auth.
- `apps/web/test/authz/export-pdf.int.test.ts`: context isolation/readability/private-name regressions, revoked+stale download and font-size assertions.
- `e2e/support/pdf.ts`: typed, defensively validated actual PDF text-size extraction.
- `e2e/pdf-exports.spec.ts`: same-session filtered CSV/PDF parity, explicit foreign-campus denials and browser PDF evidence.
- `e2e/export-completion.spec.ts`: browser-side academic PDF evidence.
- `IMPLEMENTATION_STATUS.md`, `PHASE_HANDOFF.md`, this report: final evidence and next-phase handoff.
