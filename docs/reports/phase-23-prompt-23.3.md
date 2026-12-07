# REPORT — Phase 23 · Prompt 23.3

Date: 2026-12-04 (Asia/Kolkata). Branch `phase-15-progress`, HEAD `3bf9151`. Changes remain unstaged and uncommitted. No push, deployment or non-local database operation.

Status: **COMPLETE — Prompt 23.3 completion gate met; Prompt 23.4 READY.** Phase 23 remains IN PROGRESS. Prompt 23.4 has not started.

## Precheck

Prompt 23.2 source/config/migration hashes matched all 67 frozen files; its 71-path working-tree baseline matched the handoff. Independently reran all five parsed-PDF integration cases successfully before implementation: real rendering, 237/2,001 rows, ownership, scope, expiry and purge. Its recorded full gates passed CHECKS 128 files / 1,278 tests, AUTHZ 21/21 and E2E 152 passed / two established skips. Evidence: `/tmp/p23-3-baseline.json`, `/tmp/p23-3-precheck.log`, and the [23.2 report](phase-23-prompt-23.2.md).

Read prompts.md §0, the requested plan.md §14.2 and §10.4, status/handoff, installed Next.js route-handler documentation and the useRouter guide. No owner decision or prerequisite failure blocks implementation.

## Behaviour delivered

- Every registered export exposes CSV/PDF formats, audience-filtered column metadata, strict selected-column validation and the same unpaginated scoped query. The registry expands from 22 to **46 definitions** to close previously missing list exports. Added definitions reuse canonical DAL/grid builders for structure, admins/team, clubs, snapshot catalog, imports/reports, landing cards, academics, assessments, comparison and job operations. Import history and job queries explicitly omit their UI limits for exports; UI defaults retain those limits.
- A shared `ExportMenu` supplies CSV and PDF actions throughout the admin/HQ list pages. Existing CSV labels and links remain usable; fetch-based downloads handle server errors and fresh-auth redirects. PDF columns default to visible student-table columns. The options endpoint returns only authorized column labels/keys/sensitivity, and validates the same filters and module Scope. Changing list/query/columns resets PDF selection correctly.
- Route manifest coverage explicitly classifies all **64 admin/HQ routes**: **38 list routes** and 26 reasoned non-list routes (navigation, forms, configuration and single-record/aggregate views). The test follows rendered local component imports and CSV href expressions to assert actual menus, registration and both executable formats for every expected definition. It also asserts every registered definition appears on a covered route. Adding an unclassified route fails rather than silently skipping it.
- Selected sensitive contact/academic columns require `requireFreshAuth(15)` before CSV/PDF data queries; sensitive ready-PDF downloads recheck freshness as well. The existing import-report endpoint has the same guard. Canonical academic/assessment/snapshot and academic aggregate columns are flagged sensitive. Audits record the actual format, selected columns, filters, row count and `contains_sensitive`; non-sensitive selections remain usable without re-authentication. Stale sessions receive a structured 403 and the UI navigates to the existing identity confirmation page, preserving the return URL.
- Students see **Download my data** at `/app/me/settings`, with JSON and CSV actions. `POST /api/v1/me/export` accepts only a format; the branded self Scope derives its subject from the authenticated student, including incomplete profiles. It exports their projected profile, linked accounts, work and public review feedback, coding/OSS/GitHub/manual/sync metrics, readiness/current snapshots and own academic/assessment records. Private review notes, reviewer identities, credentials/tokens and other students' records are excluded. Existing self projectors preserve field privacy.
- JSON contains named data families and an IST generation timestamp. CSV normalizes all those families into `section,record,field,value` rows, preserving nested data rather than silently dropping fields. Existing streaming CSV code supplies BOM, IST dates and formula escaping.
- A Postgres atomic counter permits **three combined JSON/CSV downloads per calendar IST day per user**, resetting exactly at midnight IST. Concurrent formats share the counter. Re-auth failures do not consume quota; transaction failures roll it back. The fourth request returns 429 with Retry-After and a clear message. Successful downloads and rate-limit refusals are separately identified in `export.own_data` audits; metadata contains no exported values. Staff without a student record cannot use this endpoint. Students remain unable to export staff lists.

## Tests added/changed

- `exports/coverage.test.ts`: **40 tests**, covering all route classifications, the 38 list routes, both formats and all 46 registry entries.
- `export-completion.int.test.ts`: own JSON/CSV isolation with real subject/foreign-subject work and a persisted private-note sentinel, safe public feedback, academic data, CSV escaping/BOM, combined quota/audits, strict subject input rejection, stale/fresh sensitive selections, no quota use before re-auth, exact IST reset, full academic-grid export and staff denial.
- Authorization matrix: real options/own-data handlers across all nine identities, including linked-student admin access and list-export student denial.
- `e2e/export-completion.spec.ts`: desktop/mobile HQ menus, real password re-auth then parsed academic PDF, incomplete-profile student JSON/CSV, foreign-subject exclusion, combined quota UI and denied list exports. Existing PDF test uses the canonical column label “Full name”.
- Focused checks before the final sequence: **49/49 tests**, AUTHZ **21/21**, and **6/6 browser tests** including the existing 237-row worker journey. Mobile own-data and academic-export screenshots were inspected; both fit the viewport with legible controls and clear feedback.

Initial focused failures were fixture/setup errors (missing academic updatedBy/session), and the new coverage test exposed omitted verification-route mapping; these were corrected without weakening assertions. Unused imports and the browser navigation lint warning were fixed; re-auth navigation now uses Next.js useRouter with bound callbacks. The first full run passed 1,319 tests and failed three router-dependent presentation tests (208.96 seconds). Their router/options setup was added, assertions now explicitly allow export controls while excluding grant mutations, and all three pass. The helper’s async/stringification lint errors and unsupported Testing Library exact option were corrected before the final gate sequence. Failure logs remain in `/tmp/p23-3-{dom,helper-lint,helper-type}-red.log`.

## Required checks

Final DB-CHECKS, CHECKS, AUTHZ and complete E2E pass. The first browser run exposed two ambiguous legacy locators and stopped after **45 passed, two failed, one interrupted and 110 not run (6.4 minutes)**. Assessment feedback was ambiguous with PDF status regions and early teardown raced its pending save; landing-card label locators matched hidden column checkboxes. Tests now select the exact Saved status and semantic textbox/spinbutton roles, preserving all assertions. Both journeys pass **4/4 on desktop/mobile (52.9 seconds)**. No application mutation or cleanup logic changed. Evidence: `/tmp/p23-3-e2e-red.log` and `/tmp/p23-3-selector-e2e.log`.

CHECKS and AUTHZ were then rerun successfully. A subsequent desktop run exposed the same broad status-locator issue in the session-revocation test; it stopped with **71 passed, one failed, one interrupted and 85 not run (6.4 minutes)**. The notice assertion now filters its exact expected revocation text. All six session-management journeys pass on desktop/mobile (**39.9 seconds**). This last one-line E2E-only change was followed by fresh format, lint and strict typecheck; application code and unit/integration tests remain identical to the final 1,322-test CHECKS run. The disposable dev database was reset/reseeded after the interrupted run. The final complete E2E result is recorded below. Evidence: `/tmp/p23-3-settings-e2e-red.log`, `/tmp/p23-3-settings-e2e.log`, `/tmp/p23-3-final-selector-checks.log`.

| Gate      | Actual result                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------ |
| DB-CHECKS | Guarded dev/test resets, migrations through 0038, DEMO seed and settings/scoring bootstrap       |
| CHECKS    | Format, lint, strict typecheck, **130 files / 1,322 tests in 208.38 seconds**, web/worker builds |
| AUTHZ     | **21/21 in 27.08 seconds**, including new options/own-data endpoints across nine identities      |
| E2E       | **156 passed / two established mobile gallery skips in 12.4 minutes**; no failing or flaky tests |

Logs: `/tmp/p23-3-final-{services,db,test-db,checks,authz,e2e}.log`.

Commands: `docker compose up -d`; `pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev && pnpm db:seed:prod-bootstrap`; `pnpm db:reset:local --test && pnpm db:migrate --test`; `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`; `pnpm test:authz`; `pnpm e2e`.

Post-run read-only SQL confirms persisted `export.csv` sensitivity flags (both true/false), four sensitive `export.pdf` requests, four own-data JSON downloads, two own-data CSV downloads and two quota refusals. Own-data audit rows mark sensitivity and distinguish downloaded/rate_limited. No exported values were queried or printed. Evidence: `/tmp/p23-3-audit-probe.log`.

All **109 frozen source/config/migration hashes** match. All **114 intended paths**, including 59 prompt-owned paths and inherited changes, are accounted for. No inherited edits outside the prompt, unexpected paths, staged changes or HEAD change. AST scan covers 56 prompt-owned TS/TSX files with no explicit any, debugger/log output or unfinished markers. Configured-secret, whitespace and final formatting checks pass. Evidence: `/tmp/p23-3-{source-hashes,final-state,final-scan,paths}.json`. Desktop/mobile screenshots were inspected. No commit, push or deployment.

## Decisions, recovery and boundaries

No new dependency, schema migration or seed change in this prompt. Reused the existing rate-limit store, self field projectors, re-auth flow and export pipeline. New flat administrative lists retain their DAL ordering, with reverse ordering when requested; no scoring formula or privacy default changed. Own-data CSV uses a normalized representation to preserve every JSON family in a single file. Both formats share the three-per-IST-day allowance.

Application rollback requires reverting only this prompt's code. Retain migration 0038, export jobs and audit/domain records; keep the expiry purge active. Do not drop retained tables. Guarded local reset scripts were used only for disposable dev/test databases.

The inherited esbuild/cross-spawn dependency advisories documented in 23.2 remain for Phase 24; this prompt adds no dependencies or exemptions. Existing analytics historical-data limitations remain unchanged. No deferred integrations or Prompt 23.4 audit work was implemented.

Open Prompt 23.3 issues / blockers: none. Owner inputs still needed: none. Next prompt readiness: **READY for Prompt 23.4 when invoked by the user**. Phase 23 remains IN PROGRESS; no final audit or later-prompt work was started.

## Changed files

59 prompt-owned paths compared with the preserved 23.2 baseline (114 total intended paths, including inherited work):

```text
IMPLEMENTATION_STATUS.md
PHASE_HANDOFF.md
apps/web/src/app/api/v1/exports/[list]/options/route.ts
apps/web/src/app/api/v1/me/export/route.ts
apps/web/src/app/app/me/settings/page.tsx
apps/web/src/app/hq/academics/page.tsx
apps/web/src/app/hq/admins/page.tsx
apps/web/src/app/hq/campuses/[slug]/page.tsx
apps/web/src/app/hq/campuses/page.tsx
apps/web/src/app/hq/jobs/page.tsx
apps/web/src/app/hq/page.tsx
apps/web/src/app/hq/readiness/snapshots/page.tsx
apps/web/src/app/hq/settings/landing/page.tsx
apps/web/src/app/hq/students/import/page.tsx
apps/web/src/components/admin/operational-views.test.tsx
apps/web/src/components/admin/operational-views.tsx
apps/web/src/components/analytics/report-pages.tsx
apps/web/src/components/assessments/assessment-page.tsx
apps/web/src/components/clubs/club-pages.tsx
apps/web/src/components/events/event-pages.tsx
apps/web/src/components/exports/download.ts
apps/web/src/components/exports/export-menu.tsx
apps/web/src/components/exports/own-data-export.tsx
apps/web/src/components/exports/pdf-export.tsx
apps/web/src/components/imports/import-job-view.tsx
apps/web/src/components/imports/import-upload-view.tsx
apps/web/src/components/opportunities/opportunity-pages.tsx
apps/web/src/components/oss/page-content.tsx
apps/web/src/components/programming/rankings-page-content.tsx
apps/web/src/components/readiness/staff-readiness-overview.tsx
apps/web/src/components/students/student-list-view.tsx
apps/web/src/components/work/verification-page.tsx
apps/web/src/lib/api-export-pdf.ts
apps/web/src/lib/api-exports.ts
apps/web/src/lib/api-import-report.ts
apps/web/src/lib/api-own-export.ts
apps/web/test/authz/authz-matrix.int.test.ts
apps/web/test/authz/authz.matrix.ts
apps/web/test/authz/export-completion.int.test.ts
docs/reports/phase-23-prompt-23.3.md
e2e/assessments.spec.ts
e2e/clubs-and-landing.spec.ts
e2e/export-completion.spec.ts
e2e/pdf-exports.spec.ts
e2e/settings.spec.ts
packages/core/src/authz/route-handler.ts
packages/core/src/authz/route-manifest.ts
packages/core/src/exports/additional.ts
packages/core/src/exports/coverage.test.ts
packages/core/src/exports/coverage.ts
packages/core/src/exports/define.ts
packages/core/src/exports/index.ts
packages/core/src/exports/own-data.ts
packages/core/src/exports/pdf.ts
packages/core/src/exports/reports.ts
packages/core/src/exports/snapshot.ts
packages/core/src/imports/jobs.ts
packages/core/src/imports/report.ts
packages/core/src/jobs/dashboard.ts
```
